/**
 * Every table rule in one place (D4): the key the app's choice is stored
 * under, its values and the one as written, and how each screen words it.
 * What else lists the rules is read from here: the values the engine and the
 * stores accept (`TABLE_RULES`), each rule as written (`AS_WRITTEN`), the
 * app's stored choices (`stores/tableRules.ts`), the keys a backup carries
 * (`db/backup.ts`), and the words of the Rules page, a pack's review, history
 * and the roll toast. A rule added here is stored, backed up and restored with
 * no other list to change; `db/backup.test.ts` takes every rule out and back.
 *
 * Plain data that imports nothing, so the engine, the stores and the database
 * layer can all read it. One engine function reads each rule where it acts
 * (`rules.ts` resolves them).
 */

/**
 * How long each rest takes under each rest length, in minutes: what a rest
 * ends of the effects in play (`effectLife.endsAtRest`), and its words.
 */
export const REST_MINUTES = {
  standard: { short: 60, long: 480 },
  gritty: { short: 480, long: 7 * 24 * 60 },
  heroic: { short: 5, long: 60 },
} as const satisfies Readonly<Record<string, Readonly<{ short: number; long: number }>>>;

type RestLength = keyof typeof REST_MINUTES;

/** A rest's length in words, for the rest card: "1 hour", "8 hours", "7 days", "5 minutes". */
export function restTakes(length: RestLength, rest: 'short' | 'long'): string {
  const minutes: number = REST_MINUTES[length][rest];
  const [n, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, 'day']
      : minutes % 60 === 0
        ? [minutes / 60, 'hour']
        : [minutes, 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

const rests = (length: RestLength) =>
  `Short ${restTakes(length, 'short')}, long ${restTakes(length, 'long')}`;

/** One value of a rule, as each screen words it. */
export interface TableRuleValueWords {
  /** On its row and in the rule's sheet: "Double the dice". */
  readonly title: string;
  /** In a pack's review, where that words it otherwise than `title`. */
  readonly inReview?: string;
  /** In a few lower-case words, for history and the roll toast: "double the dice". */
  readonly words: string;
}

interface TableRuleDef<V extends string> {
  /**
   * The localStorage key the app's choice is stored under, which a backup
   * carries too: under `cast-guidance:`, which a restore puts back in
   * localStorage. Never renamed: backups and other devices hold it.
   */
  readonly key: string;
  /** Its title on its row, its sheet and a pack's review: "Critical hits". */
  readonly title: string;
  /** Its name in a character's history, where that is not `title`. */
  readonly inHistory?: string;
  /** The value as written: what a character with no choice anywhere plays by. */
  readonly asWritten: NoInfer<V>;
  /** Every value, in the order the screens list them, the one as written first. */
  readonly values: { readonly [v in V]: TableRuleValueWords };
}

/** One rule: its values are the keys of `values`, and `asWritten` must be one of them. */
const rule = <V extends string>(def: TableRuleDef<V>): TableRuleDef<V> => def;

/** The table rules, in the order the screens list them. */
export const TABLE_RULE_DEFS = {
  /** Critical damage: double the dice, the dice's maximum plus a roll, or double the total. */
  critDamage: rule({
    key: 'cast-guidance:table-rule:critDamage',
    title: 'Critical hits',
    asWritten: 'doubleDice',
    values: {
      doubleDice: { title: 'Double the dice', words: 'double the dice' },
      maxPlusRoll: { title: 'Max the dice, then roll them', words: 'max the dice, then roll' },
      doubleTotal: { title: 'Double the total', words: 'double the total' },
    },
  }),
  /** Rests: standard, gritty (8 hours and 7 days), heroic (5 minutes and 1 hour). */
  restLength: rule({
    key: 'cast-guidance:table-rule:restLength',
    title: 'Rest length',
    asWritten: 'standard',
    values: {
      standard: { title: rests('standard'), words: 'standard' },
      gritty: { title: rests('gritty'), words: 'gritty' },
      heroic: { title: rests('heroic'), words: 'heroic' },
    },
  }),
  /**
   * Hit points each level after the first: the fixed amount, the roll, the
   * die's maximum, or the roll but never under the fixed amount. A
   * character's own choice is its `hpMethod`.
   */
  hpEachLevel: rule({
    key: 'cast-guidance:table-rule:hpEachLevel',
    title: 'HP each level',
    asWritten: 'average',
    values: {
      average: {
        title: 'The fixed amount',
        inReview: 'Always the fixed amount',
        words: 'the fixed amount',
      },
      rolled: { title: 'Roll each level', inReview: 'Always roll', words: 'rolled' },
      max: { title: "The die's maximum", inReview: 'Always the maximum', words: 'the maximum' },
      rolledAtLeastAverage: {
        title: 'Roll, never under the fixed amount',
        words: 'rolled, at least the fixed amount',
      },
    },
  }),
  /**
   * Hit points back on a long rest: all of them, half the maximum, or none
   * (only what spending hit dice heals).
   */
  hpOnLongRest: rule({
    key: 'cast-guidance:table-rule:hpOnLongRest',
    title: 'HP on a long rest',
    asWritten: 'all',
    values: {
      all: { title: 'All of it', words: 'all of it' },
      half: { title: 'Half your maximum', words: 'half the maximum' },
      hitDice: {
        title: 'None: spend hit dice to heal',
        inReview: 'None, spend hit dice to heal',
        words: 'none, hit dice heal',
      },
    },
  }),
  /** Flanking: off, advantage, or +2 to hit (offered on melee attacks). */
  flanking: rule({
    key: 'cast-guidance:table-rule:flanking',
    title: 'Flanking',
    asWritten: 'off',
    values: {
      off: { title: 'Off', words: 'off' },
      advantage: { title: 'Advantage', words: 'advantage' },
      plusTwo: { title: '+2 to hit', words: '+2 to hit' },
    },
  }),
  /**
   * Guidance and Bardic Inspiration: offered after the roll, or before it. A
   * character's own choice is its `oneUseDice`.
   */
  oneUseDice: rule({
    // The key it had before the other rules came.
    key: 'cast-guidance:one-use-dice',
    title: 'Guidance and Bardic Inspiration',
    inHistory: 'One-use dice',
    asWritten: 'after',
    values: {
      after: {
        title: 'Offered after the roll too',
        inReview: 'Offered after the roll',
        words: 'after the roll',
      },
      before: { title: 'Named before the roll', words: 'before the roll' },
    },
  }),
  /**
   * Armor worn without training: Disadvantage on Strength and Dexterity rolls
   * and no spellcasting, and in 2024 no AC from a shield, as written; or none
   * of it, for a table that waives it (`calc/ac.ts`, `derive.ts`).
   */
  armorTraining: rule({
    key: 'cast-guidance:table-rule:armorTraining',
    title: 'Armor training',
    asWritten: 'applied',
    values: {
      applied: { title: 'Untrained armor has a cost', words: 'untrained armor has a cost' },
      off: { title: 'Wear any armor freely', words: 'wear any armor freely' },
    },
  }),
};

export type TableRuleId = keyof typeof TABLE_RULE_DEFS;
export type TableRuleChoices = {
  [K in TableRuleId]: keyof (typeof TABLE_RULE_DEFS)[K]['values'] & string;
};

/** Every rule, in the order the screens list them. */
export const TABLE_RULE_IDS = Object.keys(TABLE_RULE_DEFS) as readonly TableRuleId[];

/** Each rule's values, the one as written first. */
export const TABLE_RULES = Object.fromEntries(
  TABLE_RULE_IDS.map((id): [TableRuleId, readonly string[]] => [
    id,
    Object.keys(TABLE_RULE_DEFS[id].values),
  ]),
) as { readonly [K in TableRuleId]: readonly TableRuleChoices[K][] };

const writtenRules = () =>
  Object.fromEntries(
    TABLE_RULE_IDS.map((id) => [id, TABLE_RULE_DEFS[id].asWritten]),
  ) as TableRuleChoices;

/** Each rule as written, per edition: what a character with no choice anywhere plays by. */
export const AS_WRITTEN: Readonly<Record<'2014' | '2024', Readonly<TableRuleChoices>>> = {
  '2014': writtenRules(),
  '2024': writtenRules(),
};

/** How a value of a rule is worded, or undefined for one the rule does not have. */
export function tableRuleValue(id: TableRuleId, value: unknown): TableRuleValueWords | undefined {
  const values: Readonly<Record<string, TableRuleValueWords>> = TABLE_RULE_DEFS[id].values;
  return typeof value === 'string' && Object.hasOwn(values, value) ? values[value] : undefined;
}
