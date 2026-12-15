import { singleDie } from '../../dice/expr';
import type { Collector } from '../effects/base';
import { str } from '../effects/base';
import { isWeapon, lookupItem, magicWorks, parseBonus, wornGear } from '../effects/item';
import {
  freeMasteryNames,
  masteryNames,
  weaponFitsTypes,
  weaponKindName,
} from '../effects/readers';
import type {
  Ability,
  AttackDamage,
  AttackRow,
  CharacterDoc,
  DamageRider,
  DataEntity,
  DerivedAbility,
  EffectInput,
  EngineContext,
  OffHandDamage,
} from '../types';
import { dv, effectsOf } from './core';

const PROPERTY_LABELS: Record<string, string> = {
  A: 'ammunition',
  F: 'finesse',
  H: 'heavy',
  L: 'light',
  LD: 'loading',
  R: 'reach',
  T: 'thrown',
  '2H': 'two-handed',
  V: 'versatile',
  S: 'special',
  RLD: 'reload',
  BF: 'burst fire',
};

const DMG_TYPE_LABELS: Record<string, string> = {
  A: 'acid',
  B: 'bludgeoning',
  C: 'cold',
  F: 'fire',
  O: 'force',
  L: 'lightning',
  N: 'necrotic',
  P: 'piercing',
  I: 'poison',
  Y: 'psychic',
  R: 'radiant',
  S: 'slashing',
  T: 'thunder',
};

/** A weapon's properties as written: a code and, after a bar, its book ("AF|DMG"). */
function propertyRefs(e: DataEntity): Array<{ code: string; source?: string }> {
  if (!Array.isArray(e.property)) return [];
  return e.property.flatMap((p) => {
    const ref = typeof p === 'string' ? p : (str((p as DataEntity).uid) ?? '');
    const [code = '', source] = ref.split('|');
    return code === '' ? [] : [{ code, source }];
  });
}

function propertyCodes(e: DataEntity): string[] {
  return propertyRefs(e).map((r) => r.code);
}

/**
 * A property's name as the sheet shows it. The common ones are named above;
 * any other comes from the data's own `itemProperty` list, which names each
 * one in `name` or its first entry (the DMG firearms' "AF" is Ammunition,
 * EGW's "Vst" Vestige of Divergence), from the book the weapon gives when
 * there is one. A code the data does not name either is shown as written.
 */
function propertyName(ctx: EngineContext, code: string, source: string | undefined): string {
  const known = PROPERTY_LABELS[code];
  if (known !== undefined) return known;
  const lower = (v: unknown) => str(v)?.toLowerCase();
  const all = ctx
    .byType('itemProperty')
    .filter((p) => lower(p.abbreviation) === code.toLowerCase());
  const entry =
    all.find((p) => source !== undefined && lower(p.source) === source.toLowerCase()) ?? all[0];
  const entries = entry?.entries ?? entry?.entriesTemplate;
  const first: unknown = Array.isArray(entries) ? entries[0] : undefined;
  const name =
    str(entry?.name) ??
    (typeof first === 'object' && first !== null ? str((first as DataEntity).name) : undefined);
  return name?.toLowerCase() ?? code;
}

/**
 * Damage riders declared on the item, e.g. a flaming sword's
 *
 *     "extraDamage": [{ "dmg": "1d4", "dmgType": "F" }]
 *
 * 5etools has no field for "and also 1d4 fire on every hit" (published magic
 * weapons say it in prose only), so this is ours: named after the `dmg1` /
 * `dmgType` pair it sits beside, and ignored by anything else reading the file.
 * A lone object is accepted as well as a list: one rider is the common case and
 * hand-written JSON tends to drop the brackets. The type may be a 5etools code
 * or already spelled out, since a homebrew author writes whichever they know.
 */
function extraDamageOf(e: DataEntity): DamageRider[] {
  const raw = e.extraDamage;
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const out: DamageRider[] = [];
  for (const r of list) {
    if (typeof r !== 'object' || r === null) continue;
    const { dmg, dmgType } = r as Record<string, unknown>;
    if (typeof dmg !== 'string' || dmg.trim() === '') continue;
    out.push({
      dice: dmg.trim(),
      damageType:
        typeof dmgType === 'string' && dmgType !== ''
          ? (DMG_TYPE_LABELS[dmgType] ?? dmgType)
          : undefined,
    });
  }
  return out;
}

/** A damage field's dice, or nothing for one absent or blank. */
function dieOf(v: unknown): string | undefined {
  const s = str(v)?.trim();
  return s === undefined || s === '' ? undefined : s;
}

/** How one attack with a weapon is made, as the damage bonuses that ask read it. */
interface Way {
  /** A ranged attack: a ranged weapon's, or a melee weapon's thrown. */
  attackRanged: boolean;
  /** It throws the weapon (a thrown dagger, a dart). */
  thrown: boolean;
  /** The weapon in one hand, alone (Dueling's need). */
  oneHanded: boolean;
}

/** What a carried weapon's properties say about the ways it attacks. */
interface WeaponWays {
  /** The thrown property. */
  throws: boolean;
  /** The two-handed property: never in one hand, never in the off hand. */
  twoHandedOnly: boolean;
}

/** An unarmed strike's or a natural weapon's: neither thrown nor held in two hands. */
const NO_WAYS: WeaponWays = { throws: false, twoHandedOnly: false };

function isRangedWeapon(e: DataEntity): boolean {
  const type = String(e.type ?? '').split('|')[0];
  return type === 'R' || type === 'AF';
}

/**
 * Whether a proficiency filter ("type=martial weapon|property=light;finesse") covers a
 * weapon. A clause's values are alternatives and every clause must hold, so a curated
 * grant can say "martial and ranged" in two `type` clauses. A property after `!` must
 * be absent ("property=!two-handed;!heavy").
 */
function inProficiencyFilter(e: DataEntity, filter: string): boolean {
  const category = str(e.weaponCategory)?.toLowerCase();
  if (category === undefined) return false;
  const has = propertyCodes(e).map((c) => PROPERTY_LABELS[c]);
  return filter.split('|').every((clause) => {
    const [key = '', values] = clause.split('=');
    const list = values?.split(';').map((t) => t.trim().toLowerCase()) ?? [];
    const name = key.trim().toLowerCase();
    if (name === 'type') return weaponFitsTypes(list, category, isRangedWeapon(e));
    if (name !== 'property') return true;
    const wanted = list.filter((p) => !p.startsWith('!'));
    return (
      list.every((p) => !p.startsWith('!') || !has.includes(p.slice(1))) &&
      (wanted.length === 0 || wanted.some((p) => has.includes(p)))
    );
  });
}

/** Whether the weapon proficiencies and proficiency filters given cover a weapon. */
export function isProficient(
  e: DataEntity,
  weaponProfs: readonly string[],
  filters: readonly string[],
): boolean {
  const category = str(e.weaponCategory)?.toLowerCase(); // 'simple' | 'martial'
  const name = str(e.name)?.toLowerCase() ?? '';
  for (const prof of weaponProfs) {
    const p = prof.toLowerCase();
    // The whole string: "Martial weapons that have the Light property" isn't all of them.
    if (p.replace(/ weapons?$/, '') === category) return true; // "simple", "martial weapons"
    if (p.replace(/s$/, '') === name || p === name) return true; // named weapon profs
  }
  return filters.some((f) => inProficiencyFilter(e, f));
}

export function calcAttacks(
  doc: CharacterDoc,
  col: Collector,
  effects: readonly EffectInput[],
  abilities: Record<Ability, DerivedAbility>,
  profBonus: number,
  weaponProfs: string[],
): AttackRow[] {
  const rows: AttackRow[] = [];
  // Spell attacks take theirs in the spellcasting block.
  const attackBonuses = effectsOf(effects, 'attackBonus').filter((b) => b.attack !== 'spell');
  const damageBonuses = effectsOf(effects, 'damageBonus');
  const riderDice = effectsOf(effects, 'damageDie');
  const profFilters = effectsOf(effects, 'weaponProfFilter').map((f) => f.filter);
  // The kinds of weapon whose mastery the character can use (Weapon Mastery, Weapon Master).
  const masteredKinds = new Set(
    effectsOf(effects, 'weaponMastery').map((m) => m.name.trim().toLowerCase()),
  );
  // A finesse attack takes the higher of Strength and Dexterity; a tie stays on Strength.
  const strOrDex: Ability = abilities.dex.mod > abilities.str.mod ? 'dex' : 'str';
  /**
   * A bonus's scope reaches this attack, and so do its ability and its weapon,
   * when it names them: one on a weapon reaches only that carried weapon, one
   * for weapons alone (`weaponsOnly`) no unarmed strike or natural weapon, and
   * one for kinds of weapon (`weapons`) only a carried weapon of one of them.
   */
  const reaches = (
    b: {
      scope: 'melee' | 'ranged' | 'all';
      ability?: Ability;
      weapon?: string;
      weaponsOnly?: boolean;
      weapons?: readonly string[];
    },
    ranged: boolean,
    ability: Ability,
    weapon: { id: string; kind: string } | undefined,
  ) =>
    (b.scope === 'all' || (b.scope === 'ranged') === ranged) &&
    (b.ability === undefined || b.ability === ability) &&
    (b.weapon === undefined || b.weapon === weapon?.id) &&
    (b.weaponsOnly !== true || weapon !== undefined) &&
    (b.weapons === undefined ||
      (weapon !== undefined && b.weapons.some((w) => w.trim().toLowerCase() === weapon.kind)));

  const buildRow = (
    label: string,
    ability: Ability,
    proficient: boolean,
    magicBonus: number,
    ranged: boolean,
    damageDice: string | undefined,
    damageType: string | undefined,
    versatile: string | undefined,
    properties: string[],
    range: string | undefined,
    origin: string,
    extraDamage: DamageRider[] = [],
    weapon?: { id: string; magical: boolean; kind: string },
    ways: WeaponWays = NO_WAYS,
  ): AttackRow => {
    const mod = abilities[ability].mod;
    const parts = [{ label: `${ability.toUpperCase()} modifier`, amount: mod }];
    if (proficient) parts.push({ label: 'Proficiency', amount: profBonus });
    if (magicBonus !== 0) parts.push({ label: 'Magic bonus', amount: magicBonus });
    for (const b of attackBonuses) {
      if (reaches(b, ranged, ability, weapon))
        parts.push({ label: b.origin.label, amount: b.amount });
    }

    // Thrown Weapon Fighting asks for a die of the weapon's own: a net's hit deals none.
    const hasDie = damageDice !== undefined && damageDice !== '0';
    /**
     * The damage one way of attacking deals: its die, the ability modifier
     * (`abilityMod`: none of a positive one in the off hand), the weapon's
     * bonus, and the bonuses that reach that way: by the attack's range
     * (`attackScope`), on a throw alone (`thrownOnly`), with the weapon in one
     * hand alone (`oneHandedOnly`).
     */
    const damageOf = (dice: string | undefined, way: Way, abilityMod = mod): AttackDamage => {
      let dmgMod = abilityMod + magicBonus;
      const from: string[] = [];
      const bySource = new Map<string, number>();
      for (const b of damageBonuses) {
        if (!reaches(b, ranged, ability, weapon)) continue;
        if (b.attackScope !== undefined && (b.attackScope === 'ranged') !== way.attackRanged)
          continue;
        if (b.thrownOnly === true && !(way.thrown && hasDie)) continue;
        if (b.oneHandedOnly === true && !way.oneHanded) continue;
        dmgMod += b.amount;
        if (b.amount !== 0 && !from.includes(b.origin.label)) from.push(b.origin.label);
        bySource.set(b.origin.label, (bySource.get(b.origin.label) ?? 0) + b.amount);
      }
      const against = from.filter((l) => (bySource.get(l) ?? 0) < 0);
      const suffix = dmgMod !== 0 ? (dmgMod > 0 ? `+${dmgMod}` : `${dmgMod}`) : '';
      return {
        damage: dice !== undefined ? `${dice}${suffix}` : `${Math.max(1, 1 + dmgMod)}`,
        ...(from.length > 0 ? { damageFrom: from } : {}),
        ...(against.length > 0 ? { damageAgainst: against } : {}),
      };
    };
    // The weapon's first way: a melee weapon's swing in one hand (both, for a
    // two-handed one), a ranged weapon's shot or throw (a dart's).
    const first: Way = {
      attackRanged: ranged,
      thrown: ranged && ways.throws,
      oneHanded: !ways.twoHandedOnly,
    };
    const base = damageOf(damageDice, first);
    const twoHanded =
      versatile === undefined
        ? undefined
        : damageOf(versatile, { attackRanged: ranged, thrown: false, oneHanded: false });
    // A melee weapon thrown makes a ranged attack, in one hand unless it needs both.
    const throwWay: Way = { attackRanged: true, thrown: true, oneHanded: !ways.twoHandedOnly };
    const thrown = !ranged && ways.throws ? damageOf(damageDice, throwWay) : undefined;
    const offHandOf = (way: Way): OffHandDamage => {
      const off = { ...way, oneHanded: false };
      return {
        ...damageOf(damageDice, off, Math.min(0, mod)),
        withAbility: damageOf(damageDice, off),
      };
    };
    const offHand =
      weapon === undefined || ways.twoHandedOnly
        ? undefined
        : {
            oneHanded: offHandOf(first),
            ...(thrown === undefined ? {} : { thrown: offHandOf(throwWay) }),
          };
    const riders = [
      ...extraDamage,
      ...riderDice
        .filter((d) => reaches(d, ranged, ability, weapon))
        .map((d) => ({
          dice: d.dice,
          ...(d.damageType !== undefined ? { damageType: d.damageType } : {}),
          label: d.origin.label,
        })),
    ];
    return {
      label,
      toHit: dv(parts),
      ...base,
      damageType,
      versatileDamage: twoHanded?.damage,
      ...(versatile === undefined || damageDice === undefined
        ? {}
        : { versatileDice: { oneHanded: damageDice, twoHanded: versatile } }),
      ...(twoHanded === undefined ? {} : { twoHanded }),
      ...(thrown === undefined ? {} : { thrown }),
      ...(offHand === undefined ? {} : { offHand }),
      // Riders are flat dice: the modifiers are deliberately not applied. You
      // add your Strength to the sword, not to the flames.
      extraDamage: riders,
      properties,
      range,
      ability,
      ranged,
      origin,
      ...(weapon === undefined ? {} : { weaponId: weapon.id }),
      ...(weapon?.magical === true ? { magical: true } : {}),
    };
  };

  for (const entry of doc.equipment) {
    if (!entry.equipped) continue;
    if (entry.custom?.attack !== undefined) {
      const a = entry.custom.attack;
      rows.push({
        label: entry.custom.name,
        toHit: dv([{ label: 'Custom bonus', amount: a.toHitBonus }]),
        damage: a.damage,
        damageType: a.damageType,
        extraDamage: [],
        properties: [],
        origin: 'custom',
      });
      continue;
    }
    if (entry.ref === undefined) continue;
    const e = lookupItem(col, entry.ref.name, entry.ref.source);
    if (e === undefined || !isWeapon(e)) continue;

    const props = propertyCodes(e);
    const ranged = isRangedWeapon(e);
    const finesse = props.includes('F');
    // Finesse first: a dart, ranged and finesse, takes the higher of the two.
    const ability: Ability = finesse ? strOrDex : ranged ? 'dex' : 'str';
    const range = str(e.range);
    const twoHandedOnly = props.includes('2H');
    // A converted two-handed weapon may give its die in `dmg2` alone.
    const dmg1 = dieOf(e.dmg1);
    const dmg2 = dieOf(e.dmg2);
    const dice = dmg1 ?? dmg2;
    // Versatile by its two dice, not its property: a "V" with no second die offers nothing.
    const versatile =
      dmg1 !== undefined && dmg2 !== undefined && dmg2 !== dmg1 && !twoHandedOnly
        ? dmg2
        : undefined;
    // The magic bonus and damage riders wait on attunement when the item asks for it.
    const magic = magicWorks(e, entry.attuned);
    const proficient = isProficient(e, weaponProfs, profFilters);
    // Weapon Mastery and Weapon Master each want proficiency with the weapon.
    const mastered = proficient && masteredKinds.has(weaponKindName(e));
    rows.push(
      buildRow(
        str(e.name) ?? entry.ref.name,
        ability,
        proficient,
        magic ? parseBonus(e.bonusWeapon) : 0,
        ranged,
        dice,
        str(e.dmgType) !== undefined
          ? (DMG_TYPE_LABELS[String(e.dmgType)] ?? String(e.dmgType))
          : undefined,
        versatile,
        [
          ...propertyRefs(e).map((p) => propertyName(col.ctx, p.code, p.source)),
          // 2024 weapon mastery, e.g. "Sap|XPHB" -> "mastery: sap", for a kind the
          // character has mastered, or one the weapon gives anyone.
          ...(mastered ? masteryNames(e) : freeMasteryNames(e)).map(
            (m) => `mastery: ${m.toLowerCase()}`,
          ),
        ],
        range !== undefined ? `${range} ft.` : undefined,
        str(e.name) ?? '',
        magic ? extraDamageOf(e) : [],
        // A magic item's rarity is set; a mundane weapon's is none.
        {
          id: entry.id,
          magical: typeof e.rarity === 'string' && e.rarity !== 'none',
          kind: weaponKindName(e),
        },
        { throws: props.includes('T'), twoHandedOnly },
      ),
    );
  }

  // Natural weapons from race traits (Ram, Cat's Claws, Bite, …) are unarmed
  // strikes with their own die and damage type, so proficiency always applies.
  for (const nw of effectsOf(effects, 'naturalWeapon')) {
    rows.push(
      buildRow(
        nw.label,
        nw.ability,
        true,
        0,
        false,
        nw.dice,
        nw.damageType,
        undefined,
        ['natural weapon'],
        undefined,
        nw.origin.label,
      ),
    );
  }

  // Unarmed strike is always available. Features that only enlarge its die
  // (Unarmed Fighting, Tavern Brawler, Martial Arts) replace the flat damage here
  // instead of adding a row; the biggest die wins when a character has more than
  // one, and it is named in the properties so the number is traceable. One that
  // lets the strike use Dexterity (`finesse`) does so whichever die wins, and one
  // that does not hold in armor or with a shield (`unless`) counts only without.
  const worn = wornGear(doc, col);
  const punches = effectsOf(effects, 'unarmedDamage').filter(
    (u) => u.unless === undefined || !worn.has(u.unless),
  );
  const bestPunch = punches.reduce<{ dice: string; label: string } | undefined>(
    (best, u) =>
      averageDice(u.dice) > (best === undefined ? 0 : averageDice(best.dice))
        ? { dice: u.dice, label: u.label }
        : best,
    undefined,
  );
  rows.push(
    buildRow(
      'Unarmed Strike',
      punches.some((u) => u.finesse === true) ? strOrDex : 'str',
      true,
      0,
      false,
      bestPunch?.dice,
      'bludgeoning',
      undefined,
      bestPunch === undefined ? [] : [bestPunch.label.toLowerCase()],
      undefined,
      'unarmed',
    ),
  );
  return rows;
}

/**
 * Average of an `NdM` expression, for picking the biggest unarmed die; 0 for
 * anything else, a die written without its count (`d8`) included.
 */
function averageDice(expr: string): number {
  const die = /^\d+d/.test(expr) ? singleDie(expr) : undefined;
  return die === undefined ? 0 : (die.count * (die.sides + 1)) / 2;
}
