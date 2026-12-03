import { describe, expect, it } from 'vitest';
import { fixConditionIds, MigrationError, migrateCharacter } from './migrate';
import { CHARACTER_SCHEMA_VERSION, newCharacterDoc } from './types';

describe('migrateCharacter', () => {
  it('passes a current-version document through', () => {
    const doc = newCharacterDoc('c1', 'Hero', 'tag');
    const out = migrateCharacter(doc);
    expect(out.id).toBe('c1');
    expect(out.schemaVersion).toBe(CHARACTER_SCHEMA_VERSION);
  });

  it('treats a missing schemaVersion as the base version', () => {
    const out = migrateCharacter({ id: 'x', name: 'No Version' });
    // No migrations to run from v1; returned as-is.
    expect(out.id).toBe('x');
  });

  it('rejects a document from a newer app version', () => {
    expect(() =>
      migrateCharacter({ id: 'x', schemaVersion: CHARACTER_SCHEMA_VERSION + 5 }),
    ).toThrowError(MigrationError);
  });

  const notDocs: Array<[string, unknown]> = [
    ['null', null],
    ['undefined', undefined],
    ['number', 42],
    ['string', 'nope'],
  ];
  for (const [label, input] of notDocs) {
    it(`rejects a ${label}`, () => {
      expect(() => migrateCharacter(input)).toThrowError(MigrationError);
    });
  }

  it('does not mutate identity fields it does not own', () => {
    const doc = newCharacterDoc('keep-me', 'Hero', 'tag');
    doc.notes = 'important';
    const out = migrateCharacter(doc);
    expect(out.id).toBe('keep-me');
    expect(out.notes).toBe('important');
  });

  it('spells built-in conditions as the sheet does, with no version step', () => {
    const doc = newCharacterDoc('c1', 'Hero', 'tag');
    doc.play.conditions = [{ id: 'exhaustion', level: 2 }, { id: 'Dazed' }];
    const out = migrateCharacter(doc);
    expect(out.play.conditions).toEqual([{ id: 'Exhaustion', level: 2 }, { id: 'Dazed' }]);
    expect(out.schemaVersion).toBe(CHARACTER_SCHEMA_VERSION);
    // What it read is left as it was.
    expect(doc.play.conditions[0]?.id).toBe('exhaustion');
  });
});

describe('fixConditionIds', () => {
  const docWith = (conditions: unknown) => ({ id: 'c1', play: { hp: 3, conditions } });

  it('renames a built-in condition held in another case, keeping its level and switch', () => {
    const { doc, fixes } = fixConditionIds(
      docWith([
        { id: ' POISONED ', ignored: true },
        { id: 'exhaustion', level: 3 },
        { id: 'Prone' },
      ]),
    );
    expect(doc).toEqual(
      docWith([{ id: 'Poisoned', ignored: true }, { id: 'Exhaustion', level: 3 }, { id: 'Prone' }]),
    );
    expect(fixes).toEqual([
      { from: ' POISONED ', to: 'Poisoned' },
      { from: 'exhaustion', to: 'Exhaustion' },
    ]);
  });

  it('changes nothing, and returns the same document, when every id is right', () => {
    const right = docWith([{ id: 'Exhaustion', level: 1 }, { id: 'Dazed' }, { id: 'dazed' }]);
    expect(fixConditionIds(right)).toEqual({ doc: right, fixes: [] });
    expect(fixConditionIds(right).doc).toBe(right);
    // A second run over its own result finds nothing more.
    const once = fixConditionIds(docWith([{ id: 'prone' }])).doc;
    expect(fixConditionIds(once).doc).toBe(once);
  });

  it('keeps the entry already spelled right, the one the sheet counted, and drops the other', () => {
    const { doc, fixes } = fixConditionIds(
      docWith([
        { id: 'exhaustion', level: 4 },
        { id: 'Exhaustion', level: 1 },
        { id: 'prone' },
        { id: 'PRONE', ignored: true },
      ]),
    );
    expect(doc).toEqual(docWith([{ id: 'Exhaustion', level: 1 }, { id: 'Prone' }]));
    expect(fixes).toEqual([
      { from: 'exhaustion', to: 'Exhaustion', dropped: true },
      { from: 'prone', to: 'Prone' },
      { from: 'PRONE', to: 'Prone', dropped: true },
    ]);
  });

  it('leaves a shape it does not expect alone, never throwing', () => {
    for (const doc of [
      { id: 'c1' },
      { id: 'c1', play: null },
      { id: 'c1', play: [] },
      docWith('exhaustion'),
      docWith([null, 'exhaustion', 7, { id: 3 }, { level: 1 }]),
    ]) {
      expect(fixConditionIds(doc)).toEqual({ doc, fixes: [] });
    }
    // A stray entry beside one to fix stays where it was.
    expect(fixConditionIds(docWith([null, { id: 'prone' }])).doc).toEqual(
      docWith([null, { id: 'Prone' }]),
    );
  });
});
