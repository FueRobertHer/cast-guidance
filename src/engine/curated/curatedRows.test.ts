import { describe, expect, it } from 'vitest';
import { attachBuiltInRules, loadBuiltInRules } from '@/data5e/builtInRules';
import { engineContextFor } from '@/data5e/engineAdapter';
import { normalizeDataset } from '@/data5e/normalize';
import { BUILT_IN_RULE_SETS } from '../../../tests-fixtures/testWorld';
import { RULE_SET_TYPE } from '../castGuidance';
import { deriveSheet } from '../derive';
import { Collector } from '../effects/base';
import { mechanicsOf, printingKeys } from '../effects/mechanics';
import {
  type CharacterDoc,
  type DataEntity,
  type EffectInput,
  type EffectOrigin,
  type EngineContext,
  type EntityRef,
  type FormulaSlot,
  newCharacterDoc,
} from '../types';
import { DRACONIC_ANCESTRY, DRAGONS, dragonOptions } from './draconicAncestry';
import { linkSpend } from './spendLinks';

// No data but the rule sets every registry holds: the built-in curated rows.
const ctx: EngineContext = {
  get: () => undefined,
  byType: (type) => (type === RULE_SET_TYPE ? BUILT_IN_RULE_SETS : []),
};
const origin: EffectOrigin = { label: 'Feature', uid: 'x', type: 'class' };

/**
 * The shipped rule set's curated row, emitted as the seam emits it: under the
 * key for its printing first (`from`, then the origin's uid's), as a class walk
 * looks it up, with `className` the class that gives it at `classLevel` (the
 * character's level when absent). False when no row is under the key. A row's
 * formulas are filled only at fold time: `worked` works them out here as the
 * fold does.
 */
function emitRow(
  c: Collector,
  key: string,
  o: EffectOrigin,
  from?: string,
  className?: string,
  classLevel?: number,
): boolean {
  let builtIn = false;
  mechanicsOf(c, {
    entry: {},
    label: o.label,
    origin: o,
    target: key,
    ...(className === undefined ? {} : { className }),
    ...(classLevel === undefined ? {} : { classLevel }),
    ruleKeys: printingKeys([key], from ?? '', o.uid),
    inherited: (hit) => {
      builtIn = hit !== undefined;
    },
  });
  return builtIn;
}

/**
 * The effects a collector holds, without their origin, and with each formula a
 * row fills at fold time written in the field it fills.
 */
function shown(c: Collector) {
  return c.effects.map(({ origin: _, ...e }) => {
    const { formulas, ...rest } = e as typeof e & { formulas?: readonly FormulaSlot[] };
    if (formulas === undefined) return rest;
    return { ...rest, ...Object.fromEntries(formulas.map((s) => [s.field, s.formula.text])) };
  });
}

/**
 * The collector with each row's formulas worked out in place, as
 * `fillFormulas` in `derive.ts` does at fold time: the class's level each slot
 * carries (the character's here), proficiency +2 and every ability modifier 0.
 * Only an amount may be below zero.
 */
function worked(c: Collector): Collector {
  const mod = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
  const score = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  const level = c.doc.classes.reduce((n, cl) => n + cl.levels, 0);
  for (const e of c.effects) {
    const slots = (e as { formulas?: readonly FormulaSlot[] }).formulas;
    if (slots === undefined) continue;
    for (const s of slots) {
      const scope = { level, classLevel: s.classLevel, prof: 2, hp: 10, maxHp: 10, mod, score };
      const value = s.formula.evaluate(scope);
      (e as Record<string, unknown>)[s.field] = s.field === 'amount' ? value : Math.max(0, value);
    }
    delete (e as { formulas?: unknown }).formulas;
  }
  return c;
}

function col(className?: string, levels = 5) {
  const doc = newCharacterDoc('c', 'H', 't');
  if (className) doc.classes = [{ ref: { name: className, source: 'PHB' }, levels, hp: [] }];
  return new Collector(doc, ctx);
}

describe('curated rows', () => {
  it('finds no row and emits nothing for an unknown key', () => {
    const c = col();
    expect(emitRow(c, 'nonexistent|zzz', origin)).toBe(false);
    expect(c.effects).toEqual([]);
  });

  it('emits Alert’s +5 initiative', () => {
    const c = col();
    expect(emitRow(c, 'alert|phb', origin)).toBe(true);
    expect(c.effects).toContainEqual(
      expect.objectContaining({ kind: 'initiativeBonus', amount: 5 }),
    );
  });

  it('gives Dueling one hand alone, and Thrown Weapon Fighting a throw alone', () => {
    for (const key of ['dueling|phb', 'dueling|xphb']) {
      const c = col();
      expect(emitRow(c, key, origin)).toBe(true);
      expect(shown(c)).toContainEqual({
        kind: 'damageBonus',
        scope: 'melee',
        amount: 2,
        oneHandedOnly: true,
      });
    }
    for (const key of ['thrown weapon fighting|tce', 'thrown weapon fighting|xphb']) {
      const c = col();
      expect(emitRow(c, key, origin)).toBe(true);
      expect(shown(c)).toEqual([
        { kind: 'damageBonus', scope: 'all', amount: 2, thrownOnly: true },
      ]);
    }
  });

  it('marks the rolls that give hit points back as heals, and no others', () => {
    const rolls = (key: string, className?: string) => {
      const c = col(className);
      emitRow(c, key, origin);
      return c.effects.flatMap((e) => (e.kind === 'action' && e.roll ? [e.heals === true] : []));
    };
    expect(rolls('healer|phb')).toEqual([true]);
    expect(rolls('healer|xphb')).toEqual([true]);
    expect(rolls('polearm master|phb')).toEqual([false]);
  });

  /** One field of an effect `shown` gives, whatever its kind. */
  const fieldOf = (e: object | undefined, key: string) =>
    (e as Record<string, unknown> | undefined)?.[key];

  /**
   * A class's row under the rules version `version`, from a feature of the
   * printing `from`, with the class that gives it `cls` at `levels`.
   */
  const ofVersion = (
    key: string,
    cls: string,
    levels: number,
    version: '2014' | '2024',
    from?: string,
    className = cls,
  ) => {
    const c = col(cls, levels);
    c.doc.rulesVersion = version;
    expect(emitRow(c, key, origin, from, className)).toBe(true);
    return shown(worked(c));
  };

  it('emits the Lay on Hands pool as 5 x paladin level with an action', () => {
    expect(ofVersion('lay on hands|paladin', 'Paladin', 5, '2014')).toEqual([
      {
        kind: 'resource',
        key: 'lay-on-hands',
        label: 'Lay on Hands (HP pool)',
        max: 25,
        resetOn: 'long',
      },
      {
        kind: 'action',
        economy: 'action',
        label: 'Lay on Hands',
        note: 'heal from the pool · 5 points cures a disease or poison',
      },
    ]);
  });

  it('makes Lay on Hands a bonus action under 2024 rules', () => {
    expect(ofVersion('lay on hands|paladin', 'Paladin', 3, '2024')).toEqual([
      {
        kind: 'resource',
        key: 'lay-on-hands',
        label: 'Lay on Hands (HP pool)',
        max: 15,
        resetOn: 'long',
      },
      {
        kind: 'action',
        economy: 'bonus',
        label: 'Lay on Hands',
        note: 'heal from the pool · 5 points removes Poisoned',
      },
    ]);
  });

  it('scales paladin Channel Divinity by edition and level, named for the class that gives it', () => {
    const pool = (levels: number, version: '2014' | '2024', className?: string) =>
      ofVersion('channel divinity|paladin', 'Paladin', levels, version, undefined, className);
    expect(pool(12, '2014')).toEqual([
      {
        kind: 'resource',
        key: 'channel-divinity-paladin',
        label: 'Channel Divinity (Paladin)',
        max: 1,
        resetOn: 'short',
      },
    ]);
    expect(pool(3, '2024')).toEqual([
      {
        kind: 'resource',
        key: 'channel-divinity-paladin',
        label: 'Channel Divinity (Paladin)',
        max: 2,
        resetOn: 'long',
        regainOnShort: 1,
      },
    ]);
    expect(pool(10, '2024')[0]).toMatchObject({ max: 2 });
    expect(pool(11, '2024')[0]).toMatchObject({ max: 3 });
    expect(pool(20, '2024')[0]).toMatchObject({ max: 3 });
    // A Death Knight's is this one, named for the class that has it.
    expect(pool(3, '2024', 'Death Knight')[0]).toMatchObject({
      label: 'Channel Divinity (Death Knight)',
    });
  });

  it('counts cleric Channel Divinity by edition and level', () => {
    const uses = (levels: number, version: '2014' | '2024') =>
      ofVersion('channel divinity|cleric', 'Cleric', levels, version).map((e) => fieldOf(e, 'max'));
    expect([2, 5, 6, 17, 18, 20].map((n) => uses(n, '2014'))).toEqual([
      [1],
      [1],
      [2],
      [2],
      [3],
      [3],
    ]);
    expect([2, 5, 6, 18, 20].map((n) => uses(n, '2024'))).toEqual([[2], [2], [3], [3], [3]]);
    expect(ofVersion('channel divinity|cleric', 'Cleric', 2, '2014')).toEqual([
      {
        kind: 'resource',
        key: 'channel-divinity',
        label: 'Channel Divinity',
        max: 1,
        resetOn: 'short',
      },
    ]);
  });

  it('counts Second Wind by edition and level, healing 1d10 plus the Fighter level', () => {
    const wind = (levels: number, version: '2014' | '2024', from?: string) =>
      ofVersion('second wind|fighter', 'Fighter', levels, version, from);
    expect(wind(1, '2014')).toEqual([
      { kind: 'resource', key: 'second-wind', label: 'Second Wind', max: 1, resetOn: 'short' },
      { kind: 'action', economy: 'bonus', label: 'Second Wind', roll: '1d10+1', heals: true },
    ]);
    expect(wind(1, '2024')[0]).toEqual({
      kind: 'resource',
      key: 'second-wind',
      label: 'Second Wind',
      max: 2,
      resetOn: 'long',
      regainOnShort: 1,
    });
    const uses = (levels: number, version: '2014' | '2024') =>
      fieldOf(wind(levels, version)[0], 'max');
    expect([1, 3, 4, 9, 10, 20].map((n) => uses(n, '2024'))).toEqual([2, 2, 3, 3, 4, 4]);
    expect([1, 10, 20].map((n) => uses(n, '2014'))).toEqual([1, 1, 1]);
    expect([7, 20].map((n) => fieldOf(wind(n, '2014')[1], 'roll'))).toEqual(['1d10+7', '1d10+20']);
    // The rules version decides, not the printing: a 2014 Fighter under 2024 rules.
    expect(wind(4, '2024', 'phb')[0]).toMatchObject({ max: 3, regainOnShort: 1 });
    expect(wind(4, '2014', 'xphb')[0]).toMatchObject({ max: 1, resetOn: 'short' });
  });

  it('reads a character with no rules version, or one it does not know, as 2014', () => {
    // A stored character may lack one (the reader takes any string), and the
    // sheet reads anything but 2024 as 2014.
    for (const version of [undefined, '5e']) {
      const of = (key: string, cls: string) => {
        const c = col(cls, 5);
        (c.doc as { rulesVersion?: string }).rulesVersion = version;
        expect(emitRow(c, key, origin, undefined, cls)).toBe(true);
        return shown(worked(c));
      };
      expect(of('second wind|fighter', 'Fighter'), String(version)).toEqual(
        ofVersion('second wind|fighter', 'Fighter', 5, '2014'),
      );
      expect(of('channel divinity|cleric', 'Cleric')).toEqual(
        ofVersion('channel divinity|cleric', 'Cleric', 5, '2014'),
      );
      expect(of('lay on hands|paladin', 'Paladin')).toEqual(
        ofVersion('lay on hands|paladin', 'Paladin', 5, '2014'),
      );
      expect(of('channel divinity|paladin', 'Paladin')).toHaveLength(1);
    }
  });

  it('keeps paladin and cleric Channel Divinity in separate pools', () => {
    // Sharing one key made the max depend on which class was added first, and
    // the 2024 text is explicit that the uses belong to each class separately.
    const c = col('Paladin', 5);
    c.doc.classes.push({ ref: { name: 'Cleric', source: 'PHB' }, levels: 6, hp: [] });
    emitRow(c, 'channel divinity|paladin', origin, undefined, 'Paladin');
    emitRow(c, 'channel divinity|cleric', origin, undefined, 'Cleric');
    const keys = c.effects
      .filter((e) => e.kind === 'resource')
      .map((e) => (e as Extract<typeof e, { kind: 'resource' }>).key);
    expect(new Set(keys)).toEqual(new Set(['channel-divinity-paladin', 'channel-divinity']));
  });

  it('emits Arcane Recovery once per long rest', () => {
    const c = col('Wizard', 2);
    expect(emitRow(c, 'arcane recovery|wizard', origin)).toBe(true);
    expect(c.effects).toContainEqual(
      expect.objectContaining({
        kind: 'resource',
        key: 'arcane-recovery',
        max: 1,
        resetOn: 'long',
      }),
    );
  });

  it('emits a stacking superiority-dice pool for Battle Master', () => {
    const pool = (levels: number) => {
      const c = col('Fighter', levels);
      expect(emitRow(c, 'combat superiority|battle master', origin)).toBe(true);
      return worked(c).effects.flatMap((e) =>
        e.kind === 'resource' && e.key === 'superiority-dice'
          ? [`${e.max} ${e.die} ${e.label} ${e.resetOn} ${e.stack}`]
          : [],
      );
    };
    // Four dice, five at 7 and six at 15; the die a maneuver adds to a roll is
    // a d8, a d10 at 10 and a d12 at 18.
    expect([3, 6, 7, 9, 10, 14, 15, 17, 18].map(pool)).toEqual([
      ['4 1d8 Superiority Dice (d8) short true'],
      ['4 1d8 Superiority Dice (d8) short true'],
      ['5 1d8 Superiority Dice (d8) short true'],
      ['5 1d8 Superiority Dice (d8) short true'],
      ['5 1d10 Superiority Dice (d10) short true'],
      ['5 1d10 Superiority Dice (d10) short true'],
      ['6 1d10 Superiority Dice (d10) short true'],
      ['6 1d10 Superiority Dice (d10) short true'],
      ['6 1d12 Superiority Dice (d12) short true'],
    ]);
  });

  it('gives Superior Technique and Martial Adept a d6 superiority die', () => {
    for (const key of ['superior technique|tce', 'martial adept|phb']) {
      const c = col('Fighter', 5);
      expect(emitRow(c, key, origin), key).toBe(true);
      const pool = c.effects.find((e) => e.kind === 'resource' && e.key === 'superiority-dice');
      expect(pool, key).toMatchObject({ die: '1d6', stack: true });
    }
  });

  it('gives Tides of Chaos one use a long rest, in both printings', () => {
    for (const key of ['tides of chaos|wild magic', 'tides of chaos|wild magic sorcery']) {
      const c = col('Sorcerer', 3);
      expect(emitRow(c, key, origin), key).toBe(true);
      expect(c.effects, key).toContainEqual(
        expect.objectContaining({
          kind: 'resource',
          key: 'tides-of-chaos',
          label: 'Tides of Chaos',
          max: 1,
          resetOn: 'long',
        }),
      );
    }
  });
});

describe('features that add to checks and initiative', () => {
  const printing = (uid: string): EffectOrigin => ({ label: 'Feature', uid, type: 'class' });
  const emit = (key: string, uid = 'x') => {
    const c = col();
    expect(emitRow(c, key, printing(uid))).toBe(true);
    return shown(c);
  };

  it('reads Jack of All Trades by printing: every check in 2014, skills only in 2024', () => {
    expect(emit('jack of all trades|bard', 'bard|phb')).toEqual([
      { kind: 'halfProf', round: 'down' },
    ]);
    expect(emit('jack of all trades|bard', 'bard|xphb')).toEqual([
      { kind: 'halfProf', round: 'down', skillsOnly: true },
    ]);
  });

  it('gives Remarkable Athlete half proficiency only in its 2014 printing', () => {
    expect(emit('remarkable athlete|champion', 'champion|phb')).toEqual([
      { kind: 'halfProf', round: 'up', abilities: ['str', 'dex', 'con'] },
    ]);
    // The 2024 feature grants advantage instead, and its prose holds nothing
    // the scanner would have found.
    expect(emit('remarkable athlete|champion', 'champion|xphb')).toEqual([]);
  });

  it('keeps the 2024 Dread Ambusher uses the prose scan used to find', () => {
    expect(emit('dread ambusher|gloom stalker', 'gloom stalker|xge')).toEqual([
      { kind: 'initiativeBonus', amount: 'max(0, mod.wis)' },
    ]);
    expect(emit('dread ambusher|gloom stalker', 'gloom stalker|xphb')).toContainEqual({
      kind: 'resource',
      key: 'dread-ambusher',
      label: 'Dread Ambusher',
      max: 'mod.wis',
      min: 1,
      resetOn: 'long',
    });
  });

  it.each([
    ['alert|xphb', 'profBonus'],
    ['trait:hare-trigger', 'profBonus'],
    ['aura of the sentinel|oath of the watchers', 'prof'],
    ['rakish audacity|swashbuckler', 'max(0, mod.cha)'],
    ['tactical wit|war magic', 'max(0, mod.int)'],
    ['temporal awareness|chronurgy magic', 'max(0, mod.int)'],
  ])('%s adds %s to initiative', (key, amount) => {
    expect(emit(key)).toEqual([{ kind: 'initiativeBonus', amount }]);
  });

  it('adds to the checks each feature names', () => {
    expect(emit('thaumaturge|cleric')).toEqual([
      { kind: 'checkBonus', skills: ['Arcana', 'Religion'], amount: 'max(1, mod.wis)' },
    ]);
    expect(emit('magician|druid')).toEqual([
      { kind: 'checkBonus', skills: ['Arcana', 'Nature'], amount: 'max(1, mod.wis)' },
    ]);
    expect(emit('otherworldly glamour|fey wanderer')).toEqual([
      { kind: 'checkBonus', ability: 'cha', amount: 'max(1, mod.wis)' },
    ]);
    expect(emit('elegant courtier|samurai')).toEqual([
      { kind: 'checkBonus', skills: ['Persuasion'], amount: 'mod.wis' },
    ]);
    expect(emit("trait:kefnet's blessing")).toEqual([
      { kind: 'halfProf', round: 'down', abilities: ['int'] },
    ]);
    expect(emit('observant|phb')).toEqual([{ kind: 'passivePerceptionBonus', amount: 5 }]);
  });
});

describe('pools a cost spends', () => {
  const printed = (source: string): EffectOrigin => ({
    label: 'Feature',
    uid: `feature|${source}`,
    type: 'class',
  });
  const emit = (key: string, cls: string, levels: number, from: EffectOrigin) => {
    const c = col(cls, levels);
    expect(emitRow(c, key, from)).toBe(true);
    return worked(c).effects;
  };
  const resource = (effects: EffectInput[], key: string) =>
    effects.find((e) => e.kind === 'resource' && e.key === key) as
      | Extract<EffectInput, { kind: 'resource' }>
      | undefined;
  const action = (effects: EffectInput[]) =>
    effects.find((e) => e.kind === 'action') as
      | Extract<EffectInput, { kind: 'action' }>
      | undefined;

  it('counts Wild Shape by the printing: 2 uses in 2014, more with levels in 2024', () => {
    const uses = (levels: number, source: string) =>
      resource(emit('wild shape|druid', 'Druid', levels, printed(source)), 'wild-shape')?.max;
    expect(uses(20, 'phb')).toBe(2);
    expect([2, 5, 6, 16, 17].map((level) => uses(level, 'xphb'))).toEqual([2, 2, 3, 3, 4]);
  });

  it('gives Wild Shape the slot its printing says', () => {
    const slot = (source: string) =>
      action(emit('wild shape|druid', 'Druid', 2, printed(source)))?.economy;
    expect(slot('phb')).toBe('action');
    expect(slot('xphb')).toBe('bonus');
  });

  it.each([
    ['psionic power|psi warrior', 'Fighter', 'psi-warrior-dice'],
    ['psionic power|soulknife', 'Rogue', 'soulknife-dice'],
  ])('keeps a pool per subclass for %s', (key, cls, pool) => {
    const dice = (levels: number, source: string) =>
      resource(emit(key, cls, levels, printed(source)), pool);
    // 2014: twice the proficiency bonus (+2 here), whatever the class level.
    expect([3, 17].map((level) => dice(level, 'tce')?.max)).toEqual([4, 4]);
    expect(dice(3, 'tce')?.resetOn).toBe('long');
    // 2024 prints a table.
    expect([3, 5, 9, 11, 13, 17].map((level) => dice(level, 'xphb')?.max)).toEqual([
      4, 6, 8, 8, 10, 12,
    ]);
    // The die grows at the same levels in both, on the pool's name and its die.
    const levels = [3, 4, 5, 10, 11, 16, 17];
    const sides = [6, 6, 8, 8, 10, 10, 12];
    for (const source of ['tce', 'xphb']) {
      expect(
        levels.map((level) => {
          const p = dice(level, source);
          return `${p?.label} ${p?.die}`;
        }),
        source,
      ).toEqual(sides.map((d) => `Psionic Energy Dice (d${d}) 1d${d}`));
    }
    // 2024 regains one on a short rest; 2014 regains one with its bonus action.
    expect(dice(3, 'xphb')?.regainOnShort).toBe(1);
    expect(dice(3, 'tce')?.regainOnShort).toBeUndefined();
  });

  it('keeps the 2014 bonus action that regains a die, which 2024 does not have', () => {
    const emitted = (source: string) =>
      emit('psionic power|psi warrior', 'Fighter', 3, printed(source));
    expect(resource(emitted('tce'), 'psionic-power')?.max).toBe(1);
    expect(action(emitted('tce'))?.economy).toBe('bonus');
    expect(resource(emitted('xphb'), 'psionic-power')).toBeUndefined();
    expect(action(emitted('xphb'))).toBeUndefined();
  });

  it('refills a die with the 2014 bonus action', () => {
    const emitted = emit('psionic power|soulknife', 'Rogue', 3, printed('tce'));
    expect(action(emitted)?.regains).toEqual({ resource: 'soulknife-dice', amount: 1 });
  });

  it('regains one die on a short rest in 2024, and none in 2014', () => {
    const dice = (source: string) =>
      resource(
        emit('psionic power|psi warrior', 'Fighter', 3, printed(source)),
        'psi-warrior-dice',
      );
    expect(dice('xphb')).toMatchObject({ resetOn: 'long', regainOnShort: 1 });
    expect(dice('tce')).toMatchObject({ resetOn: 'long' });
    expect(dice('tce')?.regainOnShort).toBeUndefined();
  });

  it('brings Wild Shape back by the printing: one on a short rest in 2024, all in 2014', () => {
    const shape = (source: string) =>
      resource(emit('wild shape|druid', 'Druid', 2, printed(source)), 'wild-shape');
    expect(shape('xphb')).toMatchObject({ resetOn: 'long', regainOnShort: 1 });
    expect(shape('phb')).toMatchObject({ resetOn: 'short' });
    expect(shape('phb')?.regainOnShort).toBeUndefined();
  });

  it('brings Rage back by the printing, and only 2014 is unlimited at 20', () => {
    const rage = (levels: number, source: string) =>
      resource(emit('rage|barbarian', 'Barbarian', levels, printed(source)), 'rage');
    expect(rage(3, 'xphb')).toMatchObject({ max: 3, resetOn: 'long', regainOnShort: 1 });
    expect(rage(3, 'phb')).toMatchObject({ max: 3, resetOn: 'long' });
    expect(rage(3, 'phb')?.regainOnShort).toBeUndefined();
    expect(rage(19, 'xphb')?.max).toBe(6);
    expect(rage(20, 'xphb')?.max).toBe(6);
    expect(rage(20, 'phb')?.max).toBe(99);
  });

  it.each([
    ['second wind|fighter', 'Fighter', 'second-wind'],
    ['channel divinity|cleric', 'Cleric', 'channel-divinity'],
    ['channel divinity|paladin', 'Paladin', 'channel-divinity-paladin'],
  ])('brings %s back by the rules version', (key, cls, pool) => {
    const of = (version: '2014' | '2024') => {
      const c = col(cls, 5);
      c.doc.rulesVersion = version;
      expect(emitRow(c, key, origin, undefined, cls)).toBe(true);
      return resource(worked(c).effects, pool);
    };
    expect(of('2024')).toMatchObject({ resetOn: 'long', regainOnShort: 1 });
    expect(of('2014')).toMatchObject({ resetOn: 'short' });
    expect(of('2014')?.regainOnShort).toBeUndefined();
  });

  it('gives another pool its short rest regain', () => {
    expect(emit('advanced artifice|artificer', 'Artificer', 20, printed('efa'))).toContainEqual(
      expect.objectContaining({ kind: 'resourceRegain', key: 'flash-of-genius', amount: 1 }),
    );
    expect(
      emit('dread incarnate|scion of the three', 'Rogue', 17, printed('frhof')),
    ).toContainEqual(
      expect.objectContaining({ kind: 'resourceRegain', key: 'bloodthirst', amount: 1 }),
    );
  });

  it('reads Sorcerous Restoration by the printing', () => {
    const restoration = (source: string) =>
      emit('sorcerous restoration|sorcerer', 'Sorcerer', 20, printed(source));
    expect(restoration('phb')).toEqual([
      expect.objectContaining({ kind: 'resourceRegain', key: 'sorcery-points', amount: 4 }),
    ]);
    // 2024's is a choice, once per long rest: its one use, and no regain.
    expect(restoration('xphb')).toEqual([
      expect.objectContaining({
        kind: 'resource',
        key: 'sorcerous-restoration',
        max: 1,
        resetOn: 'long',
      }),
    ]);
  });

  it('adds Metamagic Adept to Sorcery Points in either order', () => {
    const adept = emit('metamagic adept|tce', 'Sorcerer', 5, origin);
    const font = emit('font of magic|sorcerer', 'Sorcerer', 5, origin);
    expect(resource(adept, 'sorcery-points')).toMatchObject({
      max: 2,
      stack: true,
      noSlotConversion: 2,
    });
    // The sorcerer's level, read here so a class that reskins the Sorcerer has it too.
    expect(resource(font, 'sorcery-points')).toMatchObject({ max: 5, stack: true });
    expect(resource(font, 'sorcery-points')?.noSlotConversion).toBeUndefined();
  });

  it('lets Stunning Strike ride on a hit, with no slot of its own', () => {
    expect(action(emit('stunning strike|monk', 'Monk', 5, origin))?.economy).toBe('none');
  });
});

describe('the Draconic sorcerer’s dragon', () => {
  const bloodline: EffectOrigin = {
    label: 'Dragon Ancestor',
    uid: 'draconic bloodline|phb',
    type: 'subclass',
  };
  const sorcery: EffectOrigin = {
    label: 'Elemental Affinity',
    uid: 'draconic sorcery|xphb',
    type: 'subclass',
  };
  const run = (key: string, c: Collector, o: EffectOrigin) => {
    expect(emitRow(c, key, o)).toBe(true);
    return c;
  };

  it('asks the 2014 Dragon Ancestor for a dragon, and gives Draconic', () => {
    const c = run('dragon ancestor|draconic bloodline', col('Sorcerer', 1), bloodline);
    expect(c.effects).toEqual([{ kind: 'language', name: 'Draconic', origin: bloodline }]);
    expect(c.pending.map((p) => [p.id, p.label, p.options.length])).toEqual([
      ['subclass:draconic bloodline|phb:ancestor', 'Dragon Ancestor', 10],
    ]);
    // The row's dragons are the ancestry table's, which the 2014 Elemental Affinity
    // reads: an id the table lacks would name no type there.
    expect(c.pending[0]?.options.map((o) => [o.id, o.label])).toEqual(
      dragonOptions(DRAGONS).map((o) => [o.id, o.label]),
    );
  });

  it('names the ancestor’s type on the 2014 Elemental Affinity chip', () => {
    const affinity = { ...bloodline, label: 'Elemental Affinity' };
    const note = (c: Collector) =>
      run('elemental affinity|draconic bloodline', c, affinity).effects.flatMap((e) =>
        e.kind === 'action' ? [[e.economy, e.note]] : [],
      );
    expect(note(col('Sorcerer', 6))).toEqual([['none', undefined]]);
    const picked = col('Sorcerer', 6);
    picked.doc.choices['subclass:draconic bloodline|phb:ancestor'] = ['silver'];
    expect(note(picked)).toEqual([
      [
        'none',
        'resistance to cold for 1 hour · cold spells add your Charisma modifier to one damage roll',
      ],
    ]);
    // Every dragon the Dragon Ancestor offers names its ancestry table's type: the
    // probe answers the first and the last alone.
    for (const dragon of DRAGONS) {
      const c = col('Sorcerer', 6);
      c.doc.choices['subclass:draconic bloodline|phb:ancestor'] = [dragon];
      const type = DRACONIC_ANCESTRY[dragon]?.type;
      expect(note(c)).toEqual([
        [
          'none',
          `resistance to ${type} for 1 hour · ${type} spells add your Charisma modifier to one damage roll`,
        ],
      ]);
    }
    // A dragon it does not offer names none, as no type is known for it.
    const other = col('Sorcerer', 6);
    other.doc.choices['subclass:draconic bloodline|phb:ancestor'] = ['amethyst'];
    expect(note(other)).toEqual([['none', undefined]]);
  });

  it('prices the 2014 Elemental Affinity at a sorcery point, its spend link', () => {
    const affinity = { ...bloodline, label: 'Elemental Affinity' };
    const c = run('elemental affinity|draconic bloodline', col('Sorcerer', 6), affinity);
    linkSpend(c, ['elemental affinity|draconic bloodline|phb'], 'Elemental Affinity', affinity);
    const action = c.effects.find((e) => e.kind === 'action');
    expect(action?.kind === 'action' ? action.cost : undefined).toMatchObject({
      resource: expect.stringMatching(/sorcery/),
    });
  });

  it('resists the type the 2024 Elemental Affinity picks', () => {
    const open = run('elemental affinity|draconic sorcery', col('Sorcerer', 6), sorcery);
    expect(open.effects).toEqual([]);
    expect(open.pending.map((p) => [p.id, p.options.map((o) => o.id)])).toEqual([
      ['subclass:draconic sorcery|xphb:affinity', ['acid', 'cold', 'fire', 'lightning', 'poison']],
    ]);
    const picked = col('Sorcerer', 6);
    picked.doc.choices['subclass:draconic sorcery|xphb:affinity'] = ['lightning'];
    expect(run('elemental affinity|draconic sorcery', picked, sorcery).effects).toEqual([
      { kind: 'resist', damageType: 'lightning', origin: sorcery },
    ]);
  });
});

describe('free casts of a spell the class always has prepared', () => {
  const classes: DataEntity[] = [
    { name: 'Ranger', source: 'XPHB', spellcastingAbility: 'wis' },
    { name: 'Ranger', source: 'PHB', spellcastingAbility: 'wis' },
    { name: 'Paladin', source: 'XPHB', spellcastingAbility: 'cha' },
    { name: 'Warlock', source: 'XPHB', spellcastingAbility: 'cha' },
    { name: 'Death Knight', source: 'HB', spellcastingAbility: 'int' },
    // A class whose own data counts the casts, as a Death Knight's does.
    {
      name: 'Knight',
      source: 'HB',
      spellcastingAbility: 'cha',
      additionalSpells: [{ prepared: { 5: { daily: { 1: ['find steed|xphb'] } } } }],
    },
  ];
  const world: EngineContext = {
    get: (type, name, source) =>
      type === 'class' ? classes.find((c) => c.name === name && c.source === source) : undefined,
    byType: (type) => (type === RULE_SET_TYPE ? BUILT_IN_RULE_SETS : []),
  };
  /** The row as a class walk emits it: the class walked gives it, at its level. */
  const cast = (key: string, name: string, source: string, levels: number, from = source) => {
    const doc = newCharacterDoc('c', 'H', 't');
    doc.classes = [{ ref: { name, source }, levels, hp: [] }];
    const c = new Collector(doc, world);
    const uid = `${name}|${source}`.toLowerCase();
    const o: EffectOrigin = { label: 'Feature', uid, type: 'class' };
    expect(emitRow(c, key, o, from.toLowerCase(), name)).toBe(true);
    return worked(c).effects;
  };
  const resource = (effects: EffectInput[], key: string) =>
    effects.find((e) => e.kind === 'resource' && e.key === key) as
      | Extract<EffectInput, { kind: 'resource' }>
      | undefined;

  it("gives 2024 Favored Enemy Hunter's Mark casts by Ranger level", () => {
    const at = (levels: number) => cast('favored enemy|ranger', 'Ranger', 'XPHB', levels);
    expect(at(1)).toEqual([
      expect.objectContaining({ kind: 'resource', key: 'favored-enemy', max: 2, resetOn: 'long' }),
      expect.objectContaining({
        kind: 'grantSpell',
        spell: { name: "hunter's mark", source: 'xphb' },
        ability: 'wis',
        usage: '2/day',
        resourceKey: 'favored-enemy',
      }),
    ]);
    const levels = [4, 5, 9, 13, 17, 20];
    expect(levels.map((l) => resource(at(l), 'favored-enemy')?.max)).toEqual([2, 3, 4, 5, 6, 6]);
    const usage = (effects: EffectInput[]) =>
      effects.find((e) => e.kind === 'grantSpell' && e.resourceKey === 'favored-enemy') as
        | { usage?: string }
        | undefined;
    expect(levels.map((l) => usage(at(l))?.usage)).toEqual([
      '2/day',
      '3/day',
      '4/day',
      '5/day',
      '6/day',
      '6/day',
    ]);
  });

  it('gives the 2014 Favored Enemy nothing, and keeps its prose scan off as its code row did', () => {
    expect(cast('favored enemy|ranger', 'Ranger', 'PHB', 5)).toEqual([]);
    let scan: string | undefined;
    mechanicsOf(new Collector(newCharacterDoc('c', 'H', 't'), world), {
      entry: {},
      label: 'Favored Enemy',
      origin: { label: 'Favored Enemy', uid: 'ranger|phb', type: 'class' },
      target: 'favored enemy|ranger',
      ruleKeys: printingKeys(['favored enemy|ranger'], 'phb', 'ranger|phb'),
      inherited: (hit) => {
        scan = hit?.scan;
      },
    });
    expect(scan).toBe('replace');
  });

  it.each([
    [
      "paladin's smite|paladin",
      'Paladin',
      'XPHB',
      'divine smite',
      'paladin-s-smite',
      "Paladin's Smite",
      'cha',
    ],
    [
      'faithful steed|paladin',
      'Paladin',
      'XPHB',
      'find steed',
      'faithful-steed',
      'Faithful Steed',
      'cha',
    ],
    [
      'runic smite|death knight',
      'Death Knight',
      'HB',
      'rune strike',
      'runic-smite',
      'Runic Smite',
      'int',
    ],
    [
      'contact patron|warlock',
      'Warlock',
      'XPHB',
      'contact other plane',
      'contact-patron',
      'Contact Patron',
      'cha',
    ],
  ])(
    'ties %s to its spell, under the pool the prose scan made',
    (key, cls, source, spell, pool, label, ability) => {
      const made = cast(key, cls, source, 9);
      expect(made).toHaveLength(2);
      expect(resource(made, pool)).toMatchObject({ label, max: 1, resetOn: 'long' });
      expect(made.find((e) => e.kind === 'grantSpell')).toMatchObject({
        spell: { name: spell },
        ability,
        usage: '1/day',
        resourceKey: pool,
      });
    },
  );

  it("adds nothing where the class's own data counts the casts", () => {
    expect(cast('faithful steed|paladin', 'Knight', 'HB', 5, 'xphb')).toEqual([]);
  });
});

describe('pools, dice and DCs only class prose states', () => {
  const pools = (c: Collector) =>
    c.effects.flatMap((e) =>
      e.kind === 'resource' ? [`${e.key} ${e.label} ${String(e.max)} ${e.resetOn}`] : [],
    );
  const run = (key: string, c: Collector, o: EffectOrigin = origin, from?: string) => {
    expect(emitRow(c, key, o, from)).toBe(true);
    return worked(c);
  };

  it('gives Ki (2014) and Focus (2024) a point per Monk level, back on a short rest', () => {
    for (const levels of [2, 11, 20]) {
      expect(pools(run('ki|monk', col('Monk', levels)))).toEqual([`ki Ki ${levels} short`]);
      expect(pools(run("monk's focus|monk", col('Monk', levels)))).toEqual([
        `focus Focus ${levels} short`,
      ]);
    }
  });

  it('gives Indomitable one use, two from Fighter 13 and three from 17, in one pool', () => {
    const uses = (l: number) => pools(run('indomitable|fighter', col('Fighter', l)));
    expect([9, 12, 13, 16, 17].map(uses)).toEqual(
      [1, 1, 2, 2, 3].map((n) => [`indomitable Indomitable ${n} long`]),
    );
    // The 2014 cards for the later uses add nothing of their own.
    expect(run('indomitable (two uses)|fighter', col('Fighter', 13)).effects).toEqual([]);
    expect(run('indomitable (three uses)|fighter', col('Fighter', 17)).effects).toEqual([]);
  });

  it('gives the Warrior sidekick one Indomitable use, and two from 18', () => {
    const key = 'indomitable|warrior sidekick';
    expect(pools(run(key, col('Warrior Sidekick', 17)))).toEqual([
      'indomitable Indomitable 1 long',
    ]);
    expect(pools(run(key, col('Warrior Sidekick', 18)))).toEqual([
      'indomitable Indomitable 2 long',
    ]);
    const improvement = run(
      'indomitable improvement|warrior sidekick',
      col('Warrior Sidekick', 18),
    );
    expect(improvement.effects).toEqual([]);
  });

  it('gives Portent two foretelling rolls a long rest, three from Wizard 14', () => {
    for (const key of ['portent|school of divination', 'portent|diviner']) {
      expect(pools(run(key, col('Wizard', 3)))).toEqual(['portent Portent 2 long']);
      expect(pools(run(key, col('Wizard', 13)))).toEqual(['portent Portent 2 long']);
      expect(pools(run(key, col('Wizard', 14)))).toEqual(['portent Portent 3 long']);
      // The numbers are kept, each one in place of a d20 test's d20.
      expect(run(key, col('Wizard', 3)).effects).toEqual([
        expect.objectContaining({ kind: 'resource', key: 'portent', foretell: true }),
      ]);
    }
    expect(run('greater portent|diviner', col('Wizard', 14)).effects).toEqual([]);
  });

  /** A pool's slots back on a short rest: `levels below` once worked out, or none. */
  const recovers = (c: Collector) =>
    c.effects.flatMap((e) =>
      e.kind === 'resource' && e.recoversSlots !== undefined
        ? [`${e.key} ${String(e.recoversSlots)} below ${String(e.recoversBelow)}`]
        : [],
    );

  it('gives Arcane Recovery back half the Wizard level in slots, rounded up, none 6th or higher', () => {
    for (const from of ['phb', 'xphb']) {
      for (const [level, levels] of [
        [1, 1],
        [2, 1],
        [3, 2],
        [20, 10],
      ] as const) {
        const c = run('arcane recovery|wizard', col('Wizard', level), origin, from);
        expect(pools(c)).toEqual(['arcane-recovery Arcane Recovery 1 long']);
        expect(recovers(c)).toEqual([`arcane-recovery ${levels} below 6`]);
      }
    }
  });

  it('gives Natural Recovery the same, and the 2024 one a free cast of its own', () => {
    const key = 'natural recovery|circle of the land';
    const old = run(key, col('Druid', 5), origin, 'phb');
    expect(pools(old)).toEqual(['natural-recovery Natural Recovery 1 long']);
    expect(recovers(old)).toEqual(['natural-recovery 3 below 6']);
    // 2024: the slots and a Circle spell cast free are two uses, each once a long rest.
    const now = run(key, col('Druid', 6), origin, 'xphb');
    expect(pools(now)).toEqual([
      'natural-recovery Natural Recovery 1 long',
      'natural-recovery-cast Natural Recovery (free cast) 1 long',
    ]);
    expect(recovers(now)).toEqual(['natural-recovery 3 below 6']);
  });

  it('brings the 2024 Warding Flare back on a short rest from Cleric 6, with its temporary hit points', () => {
    const light = (uid: string): EffectOrigin => ({
      label: 'Warding Flare',
      uid,
      type: 'subclass',
    });
    const flare = (levels: number, uid: string, from: string) =>
      run('warding flare|light domain', col('Cleric', levels), light(uid), from).effects;
    expect(flare(6, 'light domain|xphb', 'xphb')).toEqual([
      expect.objectContaining({
        kind: 'resource',
        key: 'warding-flare',
        // The Wisdom modifier (0 here), at least 1.
        max: 0,
        min: 1,
        resetOn: 'short',
      }),
      expect.objectContaining({
        kind: 'action',
        economy: 'reaction',
        label: 'Warding Flare',
        note: 'the target gains 2d6 + your Wisdom modifier temporary hit points',
      }),
    ]);
    expect(flare(5, 'light domain|xphb', 'xphb')).toEqual([
      expect.objectContaining({ kind: 'resource', resetOn: 'long' }),
      {
        kind: 'action',
        economy: 'reaction',
        label: 'Warding Flare',
        origin: light('light domain|xphb'),
      },
    ]);
    // The 2014 domain, under either Cleric, keeps a long rest and a reaction with no note.
    expect(flare(6, 'light domain|phb', 'phb')).toEqual([
      expect.objectContaining({ kind: 'resource', resetOn: 'long' }),
      {
        kind: 'action',
        economy: 'reaction',
        label: 'Warding Flare',
        origin: light('light domain|phb'),
      },
    ]);
  });

  it('asks for two level 3 Wizard spells for Signature Spells, each free once a short rest', () => {
    const wizard: EffectOrigin = { label: 'Signature Spells', uid: 'wizard|xphb', type: 'class' };
    const open = run('signature spells|wizard', col('Wizard', 20), wizard);
    expect(open.effects).toEqual([]);
    expect(open.pending).toEqual([
      expect.objectContaining({
        id: 'class:wizard|xphb:signature',
        kind: 'spell',
        label: 'Signature Spells: two level 3 Wizard spells from your spellbook',
        count: 2,
        spellQuery: { levels: [3], classes: ['Wizard'], schools: [], ritual: false, attacks: [] },
      }),
    ]);
    const picked = col('Wizard', 20);
    picked.doc.choices['class:wizard|xphb:signature'] = ['fireball|xphb', 'counterspell|xphb'];
    run('signature spells|wizard', picked, wizard);
    // Each spell's pool, then its two grants, spell by spell.
    expect(picked.effects.map((e) => e.kind)).toEqual([
      'resource',
      'grantSpell',
      'grantSpell',
      'resource',
      'grantSpell',
      'grantSpell',
    ]);
    expect(pools(picked)).toEqual([
      'signature-spells-fireball Fireball 1 short',
      'signature-spells-counterspell Counterspell 1 short',
    ]);
    const grants = (c: Collector) =>
      c.effects.flatMap((e) =>
        e.kind === 'grantSpell'
          ? [
              `${e.spell.name}|${e.spell.source} ${e.usage} ${e.ability} ${e.resourceKey ?? '-'}${e.slotsOnly ? ' slots' : ''}`,
            ]
          : [],
      );
    expect(grants(picked)).toEqual([
      'fireball|xphb prepared int - slots',
      'fireball|xphb 1/rest int signature-spells-fireball',
      'counterspell|xphb prepared int - slots',
      'counterspell|xphb 1/rest int signature-spells-counterspell',
    ]);
    // A pick as the picker stores it keeps its own capitals.
    const named = col('Wizard', 20);
    named.doc.choices['class:wizard|xphb:signature'] = ["Leomund's Tiny Hut|PHB", 'Fireball|PHB'];
    expect(pools(run('signature spells|wizard', named, wizard))).toEqual([
      "signature-spells-leomund-s-tiny-hut Leomund's Tiny Hut 1 short",
      'signature-spells-fireball Fireball 1 short',
    ]);
    // Each grant names the spell as it was saved, its book too.
    expect(grants(named)).toEqual([
      "Leomund's Tiny Hut|PHB prepared int - slots",
      "Leomund's Tiny Hut|PHB 1/rest int signature-spells-leomund-s-tiny-hut",
      'Fireball|PHB prepared int - slots',
      'Fireball|PHB 1/rest int signature-spells-fireball',
    ]);
  });

  it('gives Harness Divine Power its own uses by class level, on a chip of the same name', () => {
    const name = 'Channel Divinity: Harness Divine Power';
    const uses = (cls: string, levels: number[]) =>
      levels.map((l) => pools(run(`${name.toLowerCase()}|${cls}`, col(cls, l))));
    const pool = (cls: string, n: number) => [`harness-divine-power-${cls} ${name} ${n} long`];
    expect(uses('cleric', [2, 5, 6, 17, 18])).toEqual(
      [1, 1, 2, 2, 3].map((n) => pool('cleric', n)),
    );
    expect(uses('paladin', [3, 6, 7, 14, 15])).toEqual(
      [1, 1, 2, 2, 3].map((n) => pool('paladin', n)),
    );
    // The chip spends a Channel Divinity and one of these uses: the pool its name shares.
    for (const [cls, resource] of [
      ['Cleric', 'channel-divinity'],
      ['Paladin', 'channel-divinity-paladin'],
    ] as const) {
      const linked = run(`${name.toLowerCase()}|${cls.toLowerCase()}`, col(cls, 7));
      expect(linkSpend(linked, [`${name}|${cls}|TCE`], name, origin)).toBe(true);
      expect(linked.effects).toContainEqual(
        expect.objectContaining({
          kind: 'action',
          economy: 'bonus',
          label: name,
          cost: { resource, amount: 1, ownUseToo: true },
        }),
      );
    }
  });

  it('names each Harness Divine Power for its class when a character has both', () => {
    const name = 'channel divinity: harness divine power';
    const label = 'Channel Divinity: Harness Divine Power';
    const both = col('Cleric', 6);
    both.doc.classes.push({ ref: { name: 'Paladin', source: 'PHB' }, levels: 3, hp: [] });
    expect(emitRow(both, `${name}|cleric`, origin, undefined, 'Cleric', 6)).toBe(true);
    expect(emitRow(both, `${name}|paladin`, origin, undefined, 'Paladin', 3)).toBe(true);
    // Each pool at its own class's level, the action sharing its name to spend it.
    expect(shown(worked(both))).toEqual([
      {
        kind: 'resource',
        key: 'harness-divine-power-cleric',
        label: `${label} (Cleric)`,
        max: 2,
        resetOn: 'long',
      },
      { kind: 'action', economy: 'bonus', label: `${label} (Cleric)` },
      {
        kind: 'resource',
        key: 'harness-divine-power-paladin',
        label: `${label} (Paladin)`,
        max: 1,
        resetOn: 'long',
      },
      { kind: 'action', economy: 'bonus', label: `${label} (Paladin)` },
    ]);
    // Alone, or beside another class: its own name, one more use at each level given.
    const alone = (cls: string, levels: number, beside?: string) => {
      const c = col(cls, levels);
      if (beside !== undefined) {
        c.doc.classes.push({ ref: { name: beside, source: 'PHB' }, levels: 5, hp: [] });
      }
      expect(emitRow(c, `${name}|${cls.toLowerCase()}`, origin, undefined, cls, levels)).toBe(true);
      return shown(worked(c)).map(
        (e) => `${'label' in e ? e.label : ''} ${'max' in e ? e.max : e.kind}`,
      );
    };
    expect([2, 5, 6, 17, 18].map((n) => alone('Cleric', n)[0])).toEqual(
      [1, 1, 2, 2, 3].map((n) => `${label} ${n}`),
    );
    expect([3, 6, 7, 14, 15].map((n) => alone('Paladin', n)[0])).toEqual(
      [1, 1, 2, 2, 3].map((n) => `${label} ${n}`),
    );
    expect(alone('Cleric', 2, 'Fighter')).toEqual([`${label} 1`, `${label} action`]);
    expect(alone('Paladin', 3, 'Wizard')).toEqual([`${label} 1`, `${label} action`]);
  });

  it('puts the Bardic Inspiration die on its chip: d6, d8 at 5, d10 at 10, d12 at 15', () => {
    const note = (levels: number) =>
      run('bardic inspiration|bard', col('Bard', levels)).effects.flatMap((e) =>
        e.kind === 'action' ? [e.note] : [],
      );
    expect([1, 4, 5, 9, 10, 14, 15].map(note)).toEqual(
      ['d6', 'd6', 'd8', 'd8', 'd10', 'd10', 'd12'].map((d) => [
        `gives one ${d} · another creature within 60 feet`,
      ]),
    );
  });

  it('puts the same die on its pool, for Peerless Skill to add, back on a short rest from 5', () => {
    const pool = (levels: number) =>
      run('bardic inspiration|bard', col('Bard', levels)).effects.flatMap((e) =>
        e.kind === 'resource' ? [`${e.die} ${e.resetOn}`] : [],
      );
    expect([1, 4, 5, 10, 15].map(pool)).toEqual([
      ['1d6 long'],
      ['1d6 long'],
      ['1d8 short'],
      ['1d10 short'],
      ['1d12 short'],
    ]);
    // As many uses as the Charisma modifier (0 here), at least 1.
    expect(run('bardic inspiration|bard', col('Bard', 1)).effects[0]).toMatchObject({
      max: 0,
      min: 1,
    });
  });

  it('rolls a Sneak Attack die for every two Rogue levels, rounded up', () => {
    const sneak = (levels: number) =>
      run('sneak attack|rogue', col('Rogue', levels)).effects.flatMap((e) =>
        e.kind === 'action' ? [`${e.economy} ${e.label} ${e.roll}`] : [],
      );
    expect([1, 2, 3, 10, 19, 20].map(sneak)).toEqual(
      [1, 1, 2, 5, 10, 10].map((n) => [`action Sneak Attack (+${n}d6 once/turn) ${n}d6`]),
    );
  });

  it('gives the maneuvers that force a save the maneuver DC, Strength or Dexterity', () => {
    const saves = (key: string) =>
      run(key, col()).effects.flatMap((e) => (e.kind === 'action' ? [[e.label, e.save]] : []));
    const SAVES: Array<[string, string]> = [
      ['Disarming Attack', 'str'],
      ['Goading Attack', 'wis'],
      ['Menacing Attack', 'wis'],
      ['Pushing Attack', 'str'],
      ['Trip Attack', 'str'],
    ];
    for (const [label, targetAbility] of SAVES) {
      for (const source of ['phb', 'xphb']) {
        expect(saves(`${label.toLowerCase()}|${source}`)).toEqual([
          [label, { targetAbility, dcAbility: 'strOrDex' }],
        ]);
      }
    }
    expect(saves('heroic leap|wow')).toEqual([
      ['Heroic Leap', { targetAbility: 'str', dcAbility: 'strOrDex' }],
    ]);
  });
});

describe('standing numbers of core class features', () => {
  const printed = (uid: string): EffectOrigin => ({ label: 'Feature', uid, type: 'class' });
  const emit = (key: string, uid: string, className?: string, levels?: number) => {
    const c = col(className, levels);
    expect(emitRow(c, key, printed(uid))).toBe(true);
    return shown(c);
  };

  it('gives Unarmored Movement by Monk level, out of armor and shield', () => {
    const bonus = (levels: number) => {
      const c = col('Monk', levels);
      expect(emitRow(c, 'unarmored movement|monk', printed('monk|phb'))).toBe(true);
      return shown(worked(c));
    };
    expect(bonus(2)).toEqual([{ kind: 'speedBonus', amount: 10, unless: 'armorOrShield' }]);
    expect(bonus(6)[0]).toMatchObject({ amount: 15 });
    expect(bonus(13)[0]).toMatchObject({ amount: 20 });
    expect(bonus(14)[0]).toMatchObject({ amount: 25 });
    expect(bonus(20)[0]).toMatchObject({ amount: 30 });
  });

  it('gives Martial Arts its die by Monk level, each printing its own, with DEX out of armor and shield', () => {
    const punch = (uid: string, levels: number, from?: string, classLevel?: number) => {
      const c = col('Monk', levels);
      expect(emitRow(c, 'martial arts|monk', printed(uid), from, 'Monk', classLevel)).toBe(true);
      return shown(c);
    };
    const dieAt = (uid: string, levels: number, from?: string, classLevel?: number) =>
      punch(uid, levels, from, classLevel).flatMap((e) =>
        e.kind === 'unarmedDamage' ? [e.dice] : [],
      )[0];
    expect(punch('monk|phb', 1)).toEqual([
      {
        kind: 'unarmedDamage',
        label: 'Martial Arts',
        dice: '1d4',
        finesse: true,
        unless: 'armorOrShield',
      },
    ]);
    const dice = (uid: string, from?: string) =>
      [1, 4, 5, 10, 11, 16, 17, 20].map((l) => dieAt(uid, l, from));
    expect(dice('monk|phb')).toEqual(['1d4', '1d4', '1d6', '1d6', '1d8', '1d8', '1d10', '1d10']);
    expect(dice('monk|xphb')).toEqual(['1d6', '1d6', '1d8', '1d8', '1d10', '1d10', '1d12', '1d12']);
    // A class copying the 2024 Monk's features (World of Warcraft's) reads the 2024 die.
    expect(dice('monk|wow', 'xphb')).toEqual(dice('monk|xphb'));
    // The Monk's own level, not the character's: Monk 4 in a level 9 character.
    expect(dieAt('monk|phb', 9, undefined, 4)).toBe('1d4');
    expect(dieAt('monk|xphb', 9, undefined, 4)).toBe('1d6');
  });

  it('gives Fast Movement and 2024 Roving out of heavy armor, and Roving climbs and swims', () => {
    expect(emit('fast movement|barbarian', 'barbarian|phb')).toEqual([
      { kind: 'speedBonus', amount: 10, unless: 'heavyArmor' },
    ]);
    expect(emit('roving|ranger', 'ranger|xphb')).toEqual([
      { kind: 'speedBonus', amount: 10, unless: 'heavyArmor' },
      { kind: 'moveSpeed', mode: 'climb', speed: 'walk' },
      { kind: 'moveSpeed', mode: 'swim', speed: 'walk' },
    ]);
    // A 2024 Roving lent to another book's class still reads as 2024.
    expect(emit('roving|ranger', 'hunter|wow')).toEqual([]);
    const lent = col();
    expect(emitRow(lent, 'roving|ranger', printed('hunter|wow'), 'xphb')).toBe(true);
    expect(lent.effects).toHaveLength(3);
  });

  it('gives the save proficiencies each printing of Slippery Mind names, and every save at Monk 14', () => {
    const saves = (key: string, uid: string) =>
      emit(key, uid).flatMap((e) => (e.kind === 'saveProf' ? [e.ability] : []));
    expect(saves('slippery mind|rogue', 'rogue|phb')).toEqual(['wis']);
    expect(saves('slippery mind|rogue', 'rogue|xphb')).toEqual(['wis', 'cha']);
    const all = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    expect(saves('diamond soul|monk', 'monk|phb')).toEqual(all);
    expect(saves('disciplined survivor|monk', 'monk|xphb')).toEqual(all);
  });

  it('raises two scores by 4 to each printing’s new maximum', () => {
    expect(emit('primal champion|barbarian', 'barbarian|phb')).toEqual([
      { kind: 'abilityBonus', ability: 'str', amount: 4, max: 24 },
      { kind: 'abilityBonus', ability: 'con', amount: 4, max: 24 },
    ]);
    expect(emit('primal champion|barbarian', 'barbarian|xphb')[0]).toMatchObject({ max: 25 });
    expect(emit('body and mind|monk', 'monk|xphb')).toEqual([
      { kind: 'abilityBonus', ability: 'dex', amount: 4, max: 25 },
      { kind: 'abilityBonus', ability: 'wis', amount: 4, max: 25 },
    ]);
  });

  it('gives the paladin’s own aura and the immunities', () => {
    expect(emit('aura of protection|paladin', 'paladin|xphb')).toEqual([
      { kind: 'saveBonus', amount: 'max(1, mod.cha)' },
    ]);
    expect(emit('aura of courage|paladin', 'paladin|phb')).toEqual([
      { kind: 'conditionImmune', condition: 'frightened', note: 'while conscious' },
    ]);
    expect(emit('aura of courage|paladin', 'paladin|xphb')[0]).toMatchObject({
      note: 'not while incapacitated',
    });
    expect(emit('divine health|paladin', 'paladin|phb')).toEqual([
      { kind: 'conditionImmune', condition: 'disease' },
    ]);
    expect(emit('purity of body|monk', 'monk|phb')).toEqual([
      { kind: 'immune', damageType: 'poison' },
      { kind: 'conditionImmune', condition: 'poisoned' },
      { kind: 'conditionImmune', condition: 'disease' },
    ]);
  });

  it('gives a Warforged’s Integrated Protection +1 AC', () => {
    const c = col();
    expect(emitRow(c, 'trait:integrated protection', origin)).toBe(true);
    expect(c.effects).toEqual([{ kind: 'acBonus', amount: 1, origin }]);
  });

  it('gives 2024 Feral Senses blindsight, and the 2014 one nothing to show', () => {
    expect(emit('feral senses|ranger', 'ranger|xphb')).toEqual([
      { kind: 'sense', sense: 'blindsight', range: 30 },
    ]);
    expect(emit('feral senses|ranger', 'ranger|phb')).toEqual([]);
  });
});

describe('always-on riders', () => {
  const printed = (uid: string): EffectOrigin => ({ label: 'Feature', uid, type: 'class' });
  const emit = (key: string, uid: string, c = col()) => {
    expect(emitRow(c, key, printed(uid))).toBe(true);
    return shown(c);
  };

  it('adds 1d8 radiant to melee hits: carried weapons in 2014, unarmed strikes too in 2024', () => {
    const die = { kind: 'damageDie', scope: 'melee', dice: '1d8', damageType: 'radiant' };
    expect(emit('improved divine smite|paladin', 'paladin|phb')).toEqual([
      { ...die, weaponsOnly: true },
    ]);
    expect(emit('radiant strikes|paladin', 'paladin|xphb')).toEqual([die]);
  });

  it('adds Charisma to the 2014 Agonizing Blast’s Eldritch Blast', () => {
    expect(emit('agonizing blast|phb', 'agonizing blast|phb')).toEqual([
      { kind: 'spellDamageBonus', amount: 'mod.cha', spells: ['eldritch blast'] },
    ]);
  });

  it('asks which Warlock cantrip the 2024 Agonizing Blast boosts, and adds Charisma to it', () => {
    const open = col();
    expect(emit('agonizing blast|xphb', 'agonizing blast|xphb', open)).toEqual([]);
    expect(open.pending).toEqual([
      expect.objectContaining({
        id: 'class:agonizing blast|xphb:cantrip',
        kind: 'spell',
        label: 'Agonizing Blast: a Warlock cantrip that deals damage',
        count: 1,
        spellQuery: { levels: [0], classes: ['Warlock'], schools: [], ritual: false, attacks: [] },
      }),
    ]);
    const picked = col();
    picked.doc.choices['class:agonizing blast|xphb:cantrip'] = ['Chill Touch|XPHB'];
    expect(emit('agonizing blast|xphb', 'agonizing blast|xphb', picked)).toEqual([
      // The stored formula, as the 2014 row's: Charisma's modifier on the sheet.
      { kind: 'spellDamageBonus', amount: 'mod.cha', spells: ['chill touch'] },
    ]);
    expect(picked.pending).toEqual([]);
  });

  /** A row read as a class walk reads it, for the features of `className`, which gives them. */
  const emitFor = (key: string, className: string | undefined) => {
    const c = col(className ?? 'Cleric', 8);
    expect(emitRow(c, key, origin, undefined, className)).toBe(true);
    return shown(c);
  };

  it('adds Wisdom to the cantrips of the class that gives Potent Spellcasting, by its own name', () => {
    const cantrips = (className: string) => ({
      kind: 'spellDamageBonus',
      amount: 'mod.wis',
      className,
      cantrips: true,
    });
    expect(emitFor('potent spellcasting|cleric', 'Cleric')).toEqual([cantrips('Cleric')]);
    expect(emitFor('potent spellcasting|druid', 'Druid')).toEqual([cantrips('Druid')]);
    // A class reskinning the Cleric reads its row under the Cleric's key, and
    // its cantrips are its own.
    expect(emitFor('potent spellcasting|cleric', 'Priest')).toEqual([cantrips('Priest')]);
    for (const domain of [
      'ambition domain (psa)',
      'arcana domain',
      'grave domain',
      'knowledge domain',
      'knowledge domain (psa)',
      'light domain',
      'peace domain',
    ]) {
      expect(emitFor(`potent spellcasting|${domain}`, 'Cleric')).toEqual([cantrips('Cleric')]);
    }
    // A domain taken under another class (a Workshop author's) adds to that class's.
    expect(emitFor('potent spellcasting|light domain', 'Bard')).toEqual([cantrips('Bard')]);
    // A call site that names no class (a feat's, a trait's) adds to no class's cantrips.
    expect(emitFor('potent spellcasting|cleric', undefined)).toEqual([]);
  });

  it('adds Intelligence to one damage roll of the evocation spells of the class that gives Empowered Evocation, in both printings', () => {
    const roll = (className: string) => ({
      kind: 'spellDamageBonus',
      amount: 'mod.int',
      className,
      school: 'V',
      oneRoll: true,
    });
    expect(emitFor('empowered evocation|school of evocation', 'Wizard')).toEqual([roll('Wizard')]);
    expect(emitFor('empowered evocation|evoker', 'Wizard')).toEqual([roll('Wizard')]);
    expect(emitFor('empowered evocation|school of evocation', 'Mage')).toEqual([roll('Mage')]);
  });
});

/**
 * The Fighter's Action Surge and the 2024 Goliath's Giant Ancestry, read as a
 * sheet reads them: a registry made from release-shaped files, and the
 * character's own view of it (`engineContextFor`). The names, levels and refs
 * are the pinned release's (v2.41.0); the prose is this file's own, written in
 * the shapes the prose scan reads, so a trait the row did not reach would show
 * the chips the scan makes of it.
 */
describe('rows a sheet reads through its engine context', () => {
  const PROSE = ['Placeholder text.'];
  const fighterFeature = (name: string, source: string, level: number): DataEntity => ({
    name,
    source,
    className: 'Fighter',
    classSource: source,
    level,
    entries: PROSE,
  });
  const fighter = (source: string, features: string[]): DataEntity => ({
    name: 'Fighter',
    source,
    hd: { number: 1, faces: 10 },
    classFeatures: features,
  });
  const giant = (name: string, text: string) => ({ type: 'item', name, entries: [text] });
  const GOLIATH: DataEntity = {
    name: 'Goliath',
    source: 'XPHB',
    size: ['M'],
    speed: 35,
    entries: [
      {
        type: 'entries',
        name: 'Giant Ancestry',
        entries: [
          'Your forebears were giants. Choose one of the following boons; you can use it a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest:',
          {
            type: 'list',
            style: 'list-hang-notitle',
            items: [
              giant("Cloud's Jaunt (Cloud Giant)", 'As a Bonus Action, you teleport a short way.'),
              giant(
                "Fire's Burn (Fire Giant)",
                'When you hit with an attack roll, the target also takes {@damage 1d10} Fire damage.',
              ),
              giant(
                "Stone's Endurance (Stone Giant)",
                'When you take damage, you can take a Reaction to roll {@dice 1d12} and lessen it.',
              ),
            ],
          },
        ],
      },
    ],
  };

  async function sheetOf(doc: CharacterDoc) {
    const reg = normalizeDataset(
      new Map<string, unknown>([
        [
          'class/class-fighter.json',
          {
            // The 2014 printing's refs leave the class's source out, as the release's do.
            class: [
              fighter('PHB', ['Action Surge|Fighter||2', 'Action Surge (two uses)|Fighter||17']),
              fighter('XPHB', ['Action Surge|Fighter|XPHB|2', 'Action Surge|Fighter|XPHB|17']),
            ],
            classFeature: [
              fighterFeature('Action Surge', 'PHB', 2),
              fighterFeature('Action Surge (two uses)', 'PHB', 17),
              fighterFeature('Action Surge', 'XPHB', 2),
              fighterFeature('Action Surge', 'XPHB', 17),
            ],
          },
        ],
        ['races.json', { race: [GOLIATH] }],
      ]),
    );
    attachBuiltInRules(reg, await loadBuiltInRules());
    return deriveSheet(doc, engineContextFor(reg, {}, doc));
  }

  function build(rulesVersion: '2014' | '2024', cls: EntityRef, levels: number): CharacterDoc {
    const doc = newCharacterDoc('s', 'Surge', 't');
    doc.rulesVersion = rulesVersion;
    doc.classes = [{ ref: cls, levels, hp: Array<'avg'>(levels).fill('avg') }];
    return doc;
  }

  it('gives a Fighter one Action Surge, worded for its edition, at level 2 and at 20', async () => {
    for (const [rules, source, note] of [
      ['2014', 'PHB', 'One additional action this turn'],
      ['2024', 'XPHB', 'One additional action (not Magic)'],
    ] as const) {
      for (const level of [2, 20]) {
        const sheet = await sheetOf(build(rules, { name: 'Fighter', source }, level));
        const surges = sheet.actions.filter((a) => a.label === 'Action Surge');
        // One chip, though the 2024 class prints the feature at 2 and at 17, and
        // spending the pool of its name, as an action with no cost does.
        expect(surges, `${source} ${level}`).toEqual([
          expect.objectContaining({ economy: 'none', note, cost: undefined }),
        ]);
        expect(sheet.resources.find((r) => r.key === 'action-surge')).toMatchObject({
          label: 'Action Surge',
          max: level >= 17 ? 2 : 1,
        });
      }
    }
  });

  const ANCESTRIES = [
    ['cloud', "Cloud's Jaunt", { economy: 'bonus' }],
    ['fire', "Fire's Burn", { economy: 'none', roll: '1d10', note: 'fire' }],
    ['frost', "Frost's Chill", { economy: 'none', roll: '1d6', note: 'cold' }],
    ['hill', "Hill's Tumble", { economy: 'none' }],
    [
      'stone',
      "Stone's Endurance",
      {
        economy: 'reaction',
        roll: '1d12',
        plainDice: true,
        note: 'reduce the damage by the roll + your Constitution modifier',
      },
    ],
    ['storm', "Storm's Thunder", { economy: 'reaction', roll: '1d8', note: 'thunder' }],
  ] as const;
  const named = (sheet: Awaited<ReturnType<typeof sheetOf>>) =>
    sheet.actions.filter(
      (a) => a.label === 'Giant Ancestry' || ANCESTRIES.some(([, label]) => a.label === label),
    );
  const goliath = () => {
    const doc = build('2024', { name: 'Fighter', source: 'XPHB' }, 5);
    doc.race = { name: 'Goliath', source: 'XPHB' };
    return doc;
  };

  it('asks a 2024 Goliath for its giant ancestry, in place of the chips its prose reads', async () => {
    const sheet = await sheetOf(goliath());
    expect(named(sheet)).toEqual([]);
    // Its uses, a number equal to proficiency, back on a long rest.
    expect(sheet.resources.find((r) => r.key === 'giant-ancestry')).toMatchObject({
      label: 'Giant Ancestry',
      max: 3,
      resetOn: 'long',
    });
    const ask = sheet.pending.find((p) => p.label === 'Giant Ancestry');
    expect(ask?.options?.map((o) => o.label)).toEqual(ANCESTRIES.map(([, label]) => label));
  });

  it('gives the chosen ancestry its own action, paid from the Giant Ancestry pool', async () => {
    const id = (await sheetOf(goliath())).pending.find((p) => p.label === 'Giant Ancestry')?.id;
    expect(id).toBeDefined();
    for (const [answer, label, reads] of ANCESTRIES) {
      const doc = goliath();
      doc.choices[id ?? ''] = [answer];
      const sheet = await sheetOf(doc);
      expect(named(sheet), answer).toEqual([
        expect.objectContaining({
          label,
          ...reads,
          cost: expect.objectContaining({ resource: 'giant-ancestry', amount: 1 }),
        }),
      ]);
      expect(sheet.pending.find((p) => p.id === id)).toBeUndefined();
    }
  });
});
