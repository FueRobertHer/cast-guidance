// Under the free rules the registry keeps what the data does not mark as free
// to share on a shelf (LEGAL-001). To the engine such an entry is on the
// device but out of reach: no "not found" warning, no wait for missing data,
// a pick of one kept as made, and `outsideFreeRules` names what a character
// is built on, so the sheet can open to a notice instead of wrong numbers.
import { describe, expect, it } from 'vitest';
import { engineContextFor, entityLookup } from '@/data5e/engineAdapter';
import { normalizeDataset } from '@/data5e/normalize';
import { hasMissingData, missingCharacterData, outsideFreeRules } from './dataNeeds';
import { deriveSheet } from './derive';
import { Collector } from './effects/base';
import { type CharacterDoc, type ChoicePrompt, type EngineContext, newCharacterDoc } from './types';

function release(): Map<string, unknown> {
  return new Map<string, unknown>([
    [
      'races.json',
      {
        race: [
          { name: 'Dwarf', source: 'PHB', srd: true, speed: 25 },
          { name: 'Aarakocra', source: 'MPMM', speed: 30 },
        ],
        subrace: [
          { name: 'Hill', source: 'PHB', raceName: 'Dwarf', raceSource: 'PHB', srd: true },
          { name: 'Mark of Warding', source: 'ERLW', raceName: 'Dwarf', raceSource: 'PHB' },
        ],
      },
    ],
    [
      'backgrounds.json',
      {
        background: [
          { name: 'Acolyte', source: 'PHB', srd: true },
          { name: 'Sage', source: 'PHB', basicRules: true },
        ],
      },
    ],
    [
      'feats.json',
      {
        feat: [
          { name: 'Grappler', source: 'PHB', srd: true },
          { name: 'Alert', source: 'PHB' },
        ],
      },
    ],
    [
      'items.json',
      {
        item: [
          { name: 'Bag of Holding', source: 'DMG', srd: true, rarity: 'uncommon' },
          { name: 'Wand of Orcus', source: 'DMG', rarity: 'artifact' },
        ],
      },
    ],
    [
      'class/class-wizard.json',
      {
        class: [
          {
            name: 'Wizard',
            source: 'PHB',
            srd: true,
            hd: { number: 1, faces: 6 },
            proficiency: ['int', 'wis'],
          },
          { name: 'Artificer', source: 'TCE', hd: { number: 1, faces: 8 } },
        ],
        subclass: [
          {
            name: 'School of Evocation',
            shortName: 'Evocation',
            source: 'PHB',
            className: 'Wizard',
            classSource: 'PHB',
            srd: true,
          },
          {
            name: 'Bladesinging',
            shortName: 'Bladesinging',
            source: 'TCE',
            className: 'Wizard',
            classSource: 'PHB',
          },
        ],
      },
    ],
  ]);
}

const freeRules = () => normalizeDataset(release(), { scope: 'srd' });
const allData = () => normalizeDataset(release(), { scope: 'full' });

function wizard(edit: (doc: CharacterDoc) => void = () => undefined): CharacterDoc {
  const doc = newCharacterDoc('w', 'Wren', 't');
  doc.abilities.method = 'manual';
  doc.classes = [{ ref: { name: 'Wizard', source: 'PHB' }, levels: 1, hp: ['avg'] }];
  edit(doc);
  return doc;
}

/** Everything the character is built on, none of it in the free rules. */
const builtOutside = (doc: CharacterDoc) => {
  doc.classes[0] = {
    ref: { name: 'Wizard', source: 'PHB' },
    subclass: { name: 'Bladesinging', source: 'TCE' },
    levels: 3,
    hp: ['avg', 'avg', 'avg'],
  };
  doc.classes.push({ ref: { name: 'Artificer', source: 'TCE' }, levels: 1, hp: ['avg'] });
  doc.race = { name: 'Dwarf', source: 'PHB' };
  doc.subrace = { name: 'Mark of Warding', source: 'ERLW' };
  doc.background = { name: 'Sage', source: 'PHB' };
  doc.feats = [{ ref: { name: 'Alert', source: 'PHB' }, instanceId: 'f1' }];
};

describe('outsideFreeRules', () => {
  it('names each class, subclass, species, background and feat the free rules hide, once', () => {
    const doc = wizard((d) => {
      builtOutside(d);
      d.choices = { 'asi-4': 'alert|phb', other: ['grappler|phb', 'alert|phb'] };
    });
    expect(outsideFreeRules(doc, entityLookup(freeRules()))).toEqual([
      'Bladesinging',
      'Artificer',
      'Mark of Warding Dwarf',
      'Sage',
      'Alert',
    ]);
  });

  it('names a feat taken through a pick, as saved', () => {
    const doc = wizard((d) => {
      d.choices = { 'asi-4': ['alert|phb'], skill: 'arcana' };
    });
    expect(outsideFreeRules(doc, entityLookup(freeRules()))).toEqual(['alert']);
  });

  it('names a species whose race alone is hidden', () => {
    const doc = wizard((d) => {
      d.race = { name: 'Aarakocra', source: 'MPMM' };
    });
    expect(outsideFreeRules(doc, entityLookup(freeRules()))).toEqual(['Aarakocra']);
  });

  it('is empty for a character built on the free rules', () => {
    const doc = wizard((d) => {
      d.classes = [
        {
          ref: { name: 'Wizard', source: 'PHB' },
          subclass: { name: 'School of Evocation', source: 'PHB' },
          levels: 1,
          hp: ['avg'],
        },
      ];
      d.race = { name: 'Dwarf', source: 'PHB' };
      d.subrace = { name: 'Hill', source: 'PHB' };
      d.background = { name: 'Acolyte', source: 'PHB' };
      d.feats = [{ ref: { name: 'Grappler', source: 'PHB' }, instanceId: 'f1' }];
    });
    expect(outsideFreeRules(doc, entityLookup(freeRules()))).toEqual([]);
  });

  it('is empty under all game data, and for a context that cannot tell', () => {
    const doc = wizard(builtOutside);
    expect(outsideFreeRules(doc, entityLookup(allData()))).toEqual([]);
    const plain: EngineContext = { get: () => undefined, byType: () => [] };
    expect(outsideFreeRules(doc, plain)).toEqual([]);
  });

  it('leaves out what is missing rather than hidden', () => {
    const doc = wizard((d) => {
      d.background = { name: 'Haunted One', source: 'CoS' };
      d.feats = [{ ref: { name: 'Lucky', source: 'PHB' }, instanceId: 'f1' }];
    });
    expect(outsideFreeRules(doc, entityLookup(freeRules()))).toEqual([]);
  });
});

describe('missingCharacterData under the free rules', () => {
  const gear = (doc: CharacterDoc, name: string, source: string) => {
    doc.equipment.push({ id: name, ref: { name, source }, qty: 1, equipped: true, attuned: false });
  };

  it('does not wait on a hidden class or a hidden equipped item', () => {
    const doc = wizard((d) => {
      d.classes.push({ ref: { name: 'Artificer', source: 'TCE' }, levels: 1, hp: ['avg'] });
      gear(d, 'Wand of Orcus', 'DMG');
    });
    const needs = missingCharacterData(doc, entityLookup(freeRules()));
    expect(needs).toEqual({ classes: [], items: false });
    expect(hasMissingData(needs)).toBe(false);
  });

  it('still waits on a class or an item that is missing', () => {
    const doc = wizard((d) => {
      d.classes.push({ ref: { name: 'Blood Hunter', source: 'TDCSR' }, levels: 1, hp: ['avg'] });
      gear(d, 'Ring of Nowhere', 'HB');
    });
    expect(missingCharacterData(doc, entityLookup(freeRules()))).toEqual({
      classes: ['Blood Hunter'],
      items: true,
    });
  });
});

describe('a derivation under the free rules', () => {
  it('warns of a missing entry, not of a hidden one', () => {
    const reg = freeRules();
    const hidden = deriveSheet(
      wizard((d) => {
        d.race = { name: 'Aarakocra', source: 'MPMM' };
        d.background = { name: 'Sage', source: 'PHB' };
        d.feats = [{ ref: { name: 'Alert', source: 'PHB' }, instanceId: 'f1' }];
      }),
      engineContextFor(reg),
    );
    expect(hidden.warnings.filter((w) => /not found/i.test(w))).toEqual([]);

    const missing = deriveSheet(
      wizard((d) => {
        d.race = { name: 'Kenku', source: 'VGM' };
        d.background = { name: 'Haunted One', source: 'CoS' };
        d.feats = [{ ref: { name: 'Lucky', source: 'PHB' }, instanceId: 'f1' }];
      }),
      engineContextFor(reg),
    );
    expect(missing.warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Race not found: kenku\|vgm/i),
        expect.stringMatching(/^Background not found: haunted one\|cos/i),
        expect.stringMatching(/^Feat not found: lucky\|phb/i),
      ]),
    );
  });

  it('warns of a hidden entry under all game data when its file is gone', () => {
    // A context without `isShelved` cannot tell, so it warns as before.
    const reg = freeRules();
    const lookup = entityLookup(reg);
    const plain: EngineContext = { get: lookup.get, byType: lookup.byType };
    const sheet = deriveSheet(
      wizard((d) => {
        d.background = { name: 'Sage', source: 'PHB' };
      }),
      plain,
    );
    expect(sheet.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/^Background not found: sage\|phb/i)]),
    );
  });
});

describe('a saved pick of a hidden entry', () => {
  const featPrompt = (count = 1): ChoicePrompt => ({
    id: 'asi-4',
    origin: { label: 'Wizard 4', uid: 'class|wizard', type: 'class' },
    kind: 'feat',
    label: 'Feat',
    count,
    options: [{ id: 'grappler|phb', label: 'Grappler' }],
  });

  const run = (picks: string | string[], prompt: ChoicePrompt, ctx: EngineContext) => {
    const col = new Collector(
      wizard((d) => {
        d.choices = { [prompt.id]: picks };
      }),
      ctx,
    );
    let applied: string[] | undefined;
    col.choice(prompt, (sel) => {
      applied = sel;
    });
    return { col, applied };
  };

  it('is kept as made: no warning, nothing applied, and the prompt does not ask again', () => {
    const { col, applied } = run('alert|phb', featPrompt(), entityLookup(freeRules()));
    expect(col.warnings).toEqual([]);
    expect(col.pending).toEqual([]);
    expect(col.resolved).toEqual([{ prompt: featPrompt(), selected: [] }]);
    expect(applied).toEqual([]);
  });

  it('counts toward the prompt alongside a pick that applies', () => {
    const { col, applied } = run(
      ['alert|phb', 'grappler|phb'],
      featPrompt(2),
      entityLookup(freeRules()),
    );
    expect(col.pending).toEqual([]);
    expect(applied).toEqual(['grappler|phb']);
  });

  it('still asks again for a pick that is missing rather than hidden', () => {
    const { col } = run('lucky|phb', featPrompt(), entityLookup(freeRules()));
    expect(col.pending).toHaveLength(1);
    expect(col.warnings[0]).toMatch(/no longer available/);
  });

  it('is not kept for a kind of prompt whose picks are not entries', () => {
    const skill: ChoicePrompt = { ...featPrompt(), kind: 'skill' };
    const { col } = run('alert|phb', skill, entityLookup(freeRules()));
    expect(col.pending).toHaveLength(1);
  });
});
