import { describe, expect, it } from 'vitest';
import itemRules from '@/rules/cast-guidance/items.json';
import { BUILT_IN_RULE_SETS } from '../../../tests-fixtures/testWorld';
import { RULE_SET_TYPE } from '../castGuidance';
import { deriveSheet } from '../derive';
import { readRuleSet } from '../effects/mechanics';
import {
  ABILITIES,
  type Ability,
  type CharacterDoc,
  type DataEntity,
  type EngineContext,
  newCharacterDoc,
} from '../types';

/**
 * What each `wornTags` row gives in place of the data's tags, as the table
 * these rows came from (`ITEM_TAG_FIXES`) said it, and as each item's text says
 * for the rows added since (the tags game data v2.42.0 added): a field given
 * replaces that tag, one left out keeps the data's. Written out here so that a
 * row giving a kind the real item has no tag of (a deck "nothing worn" on a
 * kind its data lacks), which no derive of the real data shows, is still
 * pinned.
 */
interface Given {
  resist?: string[];
  immune?: string[];
  vulnerable?: string[];
  conditionImmune?: string[];
  save?: { amount: number; abilities?: Ability[] } | null;
}
const NOTHING: Given = { resist: [], immune: [], vulnerable: [], conditionImmune: [], save: null };
const saves = (ability: Ability): Given => ({ save: { amount: 1, abilities: [ability] } });
const EXPECTED: Record<string, Given> = {
  'deck of many more things|bmt': NOTHING,
  'deck of wonder|bmt': NOTHING,
  // Paint whose rune lasts 8 hours once painted: used up, though the data
  // does not file it as a consumable.
  'glowrune pigment|bgg': NOTHING,
  'muroosa balm|egw': NOTHING,
  'moon card|bmt': NOTHING,
  // Its defenses are rolled on its table at each long rest.
  'the infernal machine of lum the mad|imr': NOTHING,
  // Frightened immunity for 10 minutes after a Bonus Action, or in its area once destroyed.
  'banner of the krig rune|skt': { conditionImmune: [] },
  // Only while incorporeal, for a charge.
  'ghost step tattoo|tce': { resist: [], conditionImmune: [] },
  'gauntlets of rage|coa': { conditionImmune: [] },
  'ring of red fury|crcotn': { conditionImmune: [] },
  'rod of alertness|dmg': { save: null },
  'rod of alertness|xdmg': { save: null },
  'shield of the blazing dreadnought|bgg': { immune: [] },
  'nightbringer|mcv2dc': { immune: [] },
  // Their immunity is switched on once a dawn: their resistance stands.
  'armor of invulnerability|xdmg': { immune: [] },
  'stormgirdle (dormant)|egw': { immune: [] },
  'stormgirdle (awakened)|egw': { immune: [] },
  'stormgirdle (exalted)|egw': { immune: [] },
  // Only inside Maddgoth's castle.
  "maddgoth's helm|wdmm": { immune: [] },
  // Only for whoever wields the shield a scale becomes, for an hour.
  'platinum scarf|ftd': { immune: [] },
  // Only from the teeth implanted, each drawn at random.
  'teeth of dahlver-nar|tce': { immune: [], vulnerable: [] },
  'mace of the black crown (awakened)|egw': { resist: ['poison'] },
  'mace of the black crown (dormant)|egw': { resist: [] },
  // Until the start of the next turn, after a Metamagic option.
  'elemental essence shard (earth)|tce': { resist: [] },
  // Only in cloud form, once a dawn.
  'nimbus coronet|bgg': { resist: [] },
  // One damage type of its list, picked at dawn or at each long rest, as
  // Nightbringer's immunity picked when attuning.
  'staff of light and shadow|wow': { resist: [] },
  'wyrmreaver gauntlets|bgg': { resist: [] },
  // Necrotic while held; the rest only in its aura, once a dawn.
  'staff of the spirit aegis|aud': { resist: ['necrotic'] },
  'netherese ring of protection|pabtso': { save: { amount: 1 } },
  'orcsplitter|pota': { conditionImmune: ['frightened'] },
  'periapt of proof against poison|xdmg': { conditionImmune: ['poisoned'] },
  'chronolometer|ai': saves('int'),
  'dimensional loop|ai': saves('str'),
  'far gear|ai': saves('cha'),
  'ioun stone, self-preservation|llk': saves('int'),
  'rotor of return|ai': saves('con'),
  'timepiece of travel|ai': saves('dex'),
  'wheel of stars|ai': saves('wis'),
  'ioun stone of vitality|imr': { save: null },
  'leather golem armor|llk': { save: null },
};

/** Every tag kind the item call site reads, so each row's kinds left out show. */
const EVERY_TAG = {
  resist: ['acid'],
  immune: ['cold'],
  vulnerable: ['fire'],
  conditionImmune: ['charmed'],
  bonusSavingThrow: '+2',
};

function world(
  items: DataEntity[],
  sets: readonly DataEntity[] = BUILT_IN_RULE_SETS,
): EngineContext {
  return {
    get: (type, name, source) =>
      type === 'item'
        ? items.find(
            (e) =>
              String(e.name).toLowerCase() === name.toLowerCase() &&
              (source === undefined || String(e.source).toLowerCase() === source.toLowerCase()),
          )
        : undefined,
    byType: (type) => (type === RULE_SET_TYPE ? [...sets] : type === 'item' ? items : []),
  };
}

function wearing(item: DataEntity): CharacterDoc {
  const doc = newCharacterDoc('c', 'Hild', 't');
  doc.equipment = [
    {
      id: 'e1',
      ref: { name: String(item.name), source: String(item.source) },
      qty: 1,
      equipped: true,
      attuned: true,
    },
  ];
  return doc;
}

const fixtureFor = (key: string): DataEntity => {
  const [name, source] = key.split('|');
  return { name, source, ...EVERY_TAG };
};

describe('the built-in worn tag rows', () => {
  it('cover the keys the table had, each once', () => {
    // The rows for the bonus fields are `wornTagFields.test.ts`'s.
    const defenses: readonly string[] = [
      'resist',
      'immune',
      'vulnerable',
      'conditionImmune',
      'saveBonus',
    ];
    const keys = itemRules.rows
      .filter(
        (r) =>
          r.part === 'wornTags' &&
          'replaces' in r &&
          (r.replaces as string[]).some((k) => defenses.includes(k)),
      )
      .flatMap((r) => r.keys);
    expect([...keys].sort()).toEqual(Object.keys(EXPECTED).sort());
    expect(readRuleSet(itemRules).problems).toEqual([]);
  });

  for (const [key, given] of Object.entries(EXPECTED)) {
    it(`give what ${key} gives in place of every tag kind it replaces`, () => {
      const item = fixtureFor(key);
      const sheet = deriveSheet(wearing(item), world([item]));
      expect(sheet.resists.map((r) => r.damageType)).toEqual(given.resist ?? EVERY_TAG.resist);
      expect(sheet.immunities.map((r) => r.damageType)).toEqual(given.immune ?? EVERY_TAG.immune);
      expect(sheet.vulnerabilities.map((r) => r.damageType)).toEqual(
        given.vulnerable ?? EVERY_TAG.vulnerable,
      );
      expect(sheet.conditionImmunities.map((c) => c.condition)).toEqual(
        given.conditionImmune ?? EVERY_TAG.conditionImmune,
      );
      const save = given.save === undefined ? { amount: 2 } : given.save;
      for (const a of ABILITIES) {
        const reaches =
          save !== null && (save.abilities === undefined || save.abilities.includes(a));
        expect(sheet.saves[a].total.value, a).toBe(reaches ? save.amount : 0);
      }
    });
  }

  /** Every tag the fixture carries, on the sheet as the data says it. */
  const everyTag = (sheet: ReturnType<typeof deriveSheet>) => {
    expect(sheet.resists.map((r) => r.damageType)).toEqual(EVERY_TAG.resist);
    expect(sheet.immunities.map((r) => r.damageType)).toEqual(EVERY_TAG.immune);
    expect(sheet.vulnerabilities.map((r) => r.damageType)).toEqual(EVERY_TAG.vulnerable);
    expect(sheet.conditionImmunities.map((c) => c.condition)).toEqual(EVERY_TAG.conditionImmune);
    for (const a of ABILITIES) expect(sheet.saves[a].total.value, a).toBe(2);
  };

  it('give nothing under a key no row names, which reads every tag', () => {
    const item: DataEntity = { name: 'Charm of Tests', source: 'TST', ...EVERY_TAG };
    everyTag(deriveSheet(wearing(item), world([item])));
  });

  it('give nothing without the rule sets: the tags stand', () => {
    const item = fixtureFor('far gear|ai');
    everyTag(deriveSheet(wearing(item), world([item], [])));
  });

  it("give nothing to a copy, whose tags are its author's", () => {
    const copy: DataEntity = {
      ...fixtureFor('far gear|ai'),
      source: 'HB',
      castGuidance: { v: 1, basedOn: 'far gear|ai' },
    };
    everyTag(deriveSheet(wearing(copy), world([copy])));
  });

  it('give a potion nothing, whose tags count once it is drunk', () => {
    const potion: DataEntity = { ...fixtureFor('far gear|ai'), type: 'P' };
    const sheet = deriveSheet(wearing(potion), world([potion]));
    expect(sheet.saves.cha.total.value).toBe(0);
    expect(sheet.resists).toEqual([]);
  });

  /** No defense of any kind on the sheet, and no save bonus. */
  const noDefense = (sheet: ReturnType<typeof deriveSheet>) => {
    expect(sheet.resists).toEqual([]);
    expect(sheet.immunities).toEqual([]);
    expect(sheet.vulnerabilities).toEqual([]);
    expect(sheet.conditionImmunities).toEqual([]);
    for (const a of ABILITIES) expect(sheet.saves[a].total.value, a).toBe(0);
  };

  it('give a consumable no defense, whose effect lasts a while once it is used', () => {
    // As game data v2.42.0 files Black Sap: a drug, tagged with what a dose does.
    const sap: DataEntity = {
      name: 'Black Sap',
      source: 'EGW',
      type: 'G',
      rarity: 'none',
      conditionImmune: ['charmed', 'frightened'],
      miscTags: ['CNS'],
    };
    noDefense(deriveSheet(wearing(sap), world([sap])));
    // Every kind of defense tag, on gear of any type the data files as used up.
    for (const type of ['G', 'OTH', 'FD', undefined]) {
      const item: DataEntity = {
        name: 'Tonic of Tests',
        source: 'TST',
        ...(type === undefined ? {} : { type }),
        ...EVERY_TAG,
        miscTags: ['CNS'],
      };
      noDefense(deriveSheet(wearing(item), world([item])));
    }
  });

  it('give a consumable what a row says in place of the kinds it replaces', () => {
    const item: DataEntity = {
      name: 'Tonic of Tests',
      source: 'TST',
      ...EVERY_TAG,
      miscTags: ['CNS'],
    };
    const sets: DataEntity[] = [
      {
        type: RULE_SET_TYPE,
        v: 1,
        name: 'Test rules',
        rows: [
          {
            part: 'wornTags',
            keys: ['tonic of tests|tst'],
            replaces: ['resist'],
            effects: [{ kind: 'resist', damageType: 'fire' }],
          },
        ],
      },
    ];
    const sheet = deriveSheet(wearing(item), world([item], sets));
    expect(sheet.resists.map((r) => r.damageType)).toEqual(['fire']);
    expect(sheet.immunities).toEqual([]);
    expect(sheet.conditionImmunities).toEqual([]);
  });

  it('give each kind they replace only the effects of that kind, once', () => {
    const item: DataEntity = { name: 'Charm of Tests', source: 'TST', ...EVERY_TAG };
    const sets: DataEntity[] = [
      {
        type: RULE_SET_TYPE,
        v: 1,
        name: 'Test rules',
        rows: [
          {
            part: 'wornTags',
            keys: ['charm of tests|tst'],
            replaces: ['resist', 'conditionImmune', 'saveBonus'],
            effects: [
              { kind: 'saveBonus', amount: 1, abilities: ['dex'] },
              { kind: 'resist', damageType: 'fire' },
              { kind: 'resist', damageType: 'cold' },
              { kind: 'conditionImmune', condition: 'frightened' },
            ],
          },
        ],
      },
    ];
    const sheet = deriveSheet(wearing(item), world([item], sets));
    expect(sheet.resists.map((r) => r.damageType)).toEqual(['fire', 'cold']);
    expect(sheet.immunities.map((r) => r.damageType)).toEqual(['cold']);
    expect(sheet.vulnerabilities.map((r) => r.damageType)).toEqual(['fire']);
    expect(sheet.conditionImmunities.map((c) => c.condition)).toEqual(['frightened']);
    expect(sheet.saves.dex.total.value).toBe(1);
    expect(sheet.saves.wis.total.value).toBe(0);
  });
});

describe('a worn tag row, read', () => {
  const read = (row: Record<string, unknown>, more: Record<string, unknown>[] = []) =>
    readRuleSet({ type: RULE_SET_TYPE, v: 1, name: 'Test rules', rows: [row, ...more] });
  const row = (fields: Record<string, unknown>) => ({
    part: 'wornTags',
    keys: ['charm of tests|tst'],
    replaces: ['resist'],
    effects: [],
    ...fields,
  });

  it('keeps the kinds it replaces and its effects', () => {
    const set = read(row({ effects: [{ kind: 'resist', damageType: 'fire' }] }));
    expect(set.problems).toEqual([]);
    expect(set.rows[0]?.replaces).toEqual(['resist']);
    expect(set.rows[0]?.effects.map((t) => t.effect)).toEqual([
      { kind: 'resist', damageType: 'fire' },
    ]);
  });

  it.each([
    ['no replaces', { replaces: undefined }, '"replaces" lists kinds of tag'],
    ['an empty list', { replaces: [] }, '"replaces" lists kinds of tag'],
    [
      'a kind that is not a tag',
      { replaces: ['acBonus'] },
      '"replaces": "acBonus" is not a kind of tag',
    ],
    ['a kind twice', { replaces: ['resist', 'resist'] }, '"replaces" names "resist" twice'],
    [
      'an effect of a kind no tag is',
      { effects: [{ kind: 'acBonus', amount: 1 }] },
      'an effect of kind "acBonus" is not a kind of tag it can replace',
    ],
    [
      'an effect of a kind it does not replace',
      { effects: [{ kind: 'immune', damageType: 'fire' }] },
      'gives a "immune" but does not replace that kind',
    ],
    [
      'an effect it cannot read, which would take a tag away',
      { effects: [{ kind: 'resist', damageType: 5 }] },
      'an effect it cannot read would take a tag away',
    ],
  ])('leaves out a row with %s, and its keys stay free', (_, fields, problem) => {
    const set = read(row(fields), [row({ replaces: ['immune'] })]);
    expect(set.problems.join('; ')).toContain(problem);
    expect(set.rows).toHaveLength(1);
    expect(set.rows[0]?.replaces).toEqual(['immune']);
  });

  it('takes no level and no scan', () => {
    for (const field of ['level', 'scan']) {
      const set = read(row({ [field]: field === 'level' ? 3 : 'keep' }));
      expect(set.problems.join('; ')).toContain(`"${field}" is not a field a wornTags row has`);
      expect(set.rows).toEqual([]);
    }
  });
});
