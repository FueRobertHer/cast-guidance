import { describe, expect, it } from 'vitest';
import { fixConditionIds, fixExtraActionKinds, MigrationError, migrateCharacter } from './migrate';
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

describe('fixExtraActionKinds', () => {
  const extra = (label: string, note: string | undefined, more: Record<string, unknown> = {}) => ({
    kind: 'extraAction',
    label,
    ...(note === undefined ? {} : { note }),
    ...more,
  });
  const effect = (id: string, parts: unknown[]) => ({ id, name: id, parts });
  const docWith = (activeEffects: unknown, keptEffects?: unknown): Record<string, unknown> => ({
    id: 'c1',
    play: { conditions: [], activeEffects },
    ...(keptEffects === undefined ? {} : { keptEffects }),
  });

  it("names the slot of one more bonus action or reaction from the builder's words, in play and kept", () => {
    const doc = docWith(
      [
        effect('a', [
          { kind: 'acBonus', amount: 1 },
          extra('Ember bonus action', 'one more bonus action each turn'),
        ]),
      ],
      [effect('k', [extra('Ember reaction', 'one more reaction each turn')])],
    );
    const out = fixExtraActionKinds(doc);
    expect(out).toEqual(
      docWith(
        [
          effect('a', [
            { kind: 'acBonus', amount: 1 },
            extra('Ember bonus action', 'one more bonus action each turn', { economy: 'bonus' }),
          ]),
        ],
        [
          effect('k', [
            extra('Ember reaction', 'one more reaction each turn', { economy: 'reaction' }),
          ]),
        ],
      ),
    );
    // What it read is left as it was, and a second pass changes nothing.
    expect(
      (doc.play as { activeEffects: Array<{ parts: object[] }> }).activeEffects[0]?.parts[1],
    ).toEqual(extra('Ember bonus action', 'one more bonus action each turn'));
    expect(fixExtraActionKinds(out)).toBe(out);
  });

  it('leaves an action, Haste, a slot already named and words it does not know alone, returning the same document', () => {
    const doc = docWith(
      [
        effect('haste', [
          extra('Haste action', 'Attack (one attack only), Dash, Disengage, Hide or Utilize'),
        ]),
        effect('one', [extra('Ember action', 'one more action each turn')]),
        effect('named', [
          extra('Ember reaction', 'one more reaction each turn', { economy: 'bonus' }),
        ]),
        effect('mine', [extra('Ember bonus action', 'One more bonus action each turn')]),
        effect('none', [extra('Ember reaction', undefined)]),
        // A Workshop author's own label, whatever note was typed: not the builder's.
        effect('workshop', [extra('Dash or Hide', 'one more reaction each turn')]),
        effect('crossed', [extra('Ember reaction', 'one more bonus action each turn')]),
        effect('glued', [extra('Overreaction', 'one more reaction each turn')]),
        effect('other', [{ kind: 'acBonus', amount: 1, note: 'one more reaction each turn' }]),
      ],
      [effect('k', [extra('Ember reaction', 'constructor'), extra('Ember reaction', 'toString')])],
    );
    expect(fixExtraActionKinds(doc)).toBe(doc);
  });

  it('leaves a shape it does not expect alone, never throwing', () => {
    const odd: Array<Record<string, unknown>> = [
      { id: 'c1' },
      { id: 'c1', play: null },
      { id: 'c1', play: [] },
      docWith('nope', { parts: [] }),
      docWith([null, 3, 'x', { id: 'e' }, { id: 'e', parts: 'x' }], [null]),
      docWith([effect('e', [null, 7, [extra('Ember reaction', 'one more reaction each turn')]])]),
    ];
    for (const doc of odd) expect(fixExtraActionKinds(doc)).toBe(doc);
  });

  it('fixes a kept one when play is not an object', () => {
    const doc = {
      id: 'c1',
      play: null,
      keptEffects: [effect('k', [extra('Its reaction', 'one more reaction each turn')])],
    };
    expect(fixExtraActionKinds(doc)).toEqual({
      ...doc,
      keptEffects: [
        effect('k', [
          extra('Its reaction', 'one more reaction each turn', { economy: 'reaction' }),
        ]),
      ],
    });
  });

  it('runs on every read, with no version step', () => {
    const doc = newCharacterDoc('c1', 'Hero', 'tag');
    doc.play.activeEffects = [
      {
        id: 'e1',
        name: 'Ember',
        parts: [
          { kind: 'extraAction', label: 'Ember reaction', note: 'one more reaction each turn' },
        ],
      },
    ];
    const out = migrateCharacter(doc);
    expect(out.play.activeEffects?.[0]?.parts).toEqual([
      {
        kind: 'extraAction',
        label: 'Ember reaction',
        note: 'one more reaction each turn',
        economy: 'reaction',
      },
    ]);
    expect(out.schemaVersion).toBe(CHARACTER_SCHEMA_VERSION);
  });
});
