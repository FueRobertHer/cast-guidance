/**
 * How a spell's dice grow with a higher slot, read from its text: the slot
 * levels an upcast tag lists, the slot levels a sentence names, a step from
 * the text where no tag gives one, and the dice a sentence sets outright
 * ("the damage increases to 3d8"). Shared by the sheet's cast rolls, the
 * rules text's roll chips and the Fight Club converter.
 *
 * Relative imports only: the data audit loads the cast rolls under plain Bun.
 */

import { namesDice } from './rollTags';

/** All prose in entries, flattened: strings, names, and the entries, items and rows under them. */
export function entriesText(entries: unknown): string {
  const out: string[] = [];
  const walk = (e: unknown) => {
    if (typeof e === 'string') out.push(e);
    else if (Array.isArray(e)) e.forEach(walk);
    else if (e !== null && typeof e === 'object') {
      const o = e as Record<string, unknown>;
      if (typeof o.name === 'string') out.push(o.name);
      walk(o.entries);
      walk(o.items);
      walk(o.rows);
    }
  };
  walk(entries);
  return out.join('\n');
}

/**
 * The slot levels an upcast tag lists: single levels and ranges, comma
 * separated ("2-9", or "2,4,6,8" for a spell that grows every two levels).
 * Undefined for any other shape.
 */
export function tagLevels(list: string): number[] | undefined {
  const levels = new Set<number>();
  for (const part of list.split(',')) {
    const range = part.trim().match(/^(\d{1,2})(?:-(\d{1,2}))?$/);
    if (range === null) return undefined;
    const from = Number(range[1]);
    const to = Number(range[2] ?? range[1]);
    for (let level = from; level <= to; level++) levels.add(level);
  }
  return levels.size > 0 ? [...levels].sort((a, b) => a - b) : undefined;
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const ORDINAL = '(\\d)(?:st|nd|rd|th)';

/**
 * The ways a sentence names the slots it is about, each with the levels it
 * means. None looks outside its own match (no anchor, `\b` or lookaround), each
 * matches at one length from a given start, and no match can begin inside
 * another of its pattern: so the phrases in a stretch of a text are those of
 * the whole text that lie within it, which `setDiceOf` counts on.
 */
const SLOT_PHRASES: ReadonlyArray<[RegExp, (m: RegExpMatchArray) => number[]]> = [
  // "a spell slot of 7th level or higher"
  [new RegExp(`spell slot of ${ORDINAL} level or higher`, 'gi'), (m) => range(Number(m[1]), 9)],
  // "a spell slot of 5th or 6th level"
  [
    new RegExp(`spell slot of ${ORDINAL} or ${ORDINAL} level`, 'gi'),
    (m) => [Number(m[1]), Number(m[2])],
  ],
  // "a 3rd- or 4th-level spell slot"
  [
    new RegExp(`${ORDINAL}- or ${ORDINAL}-level spell slot`, 'gi'),
    (m) => [Number(m[1]), Number(m[2])],
  ],
  // "a 5th or 6th level spell slot"
  [
    new RegExp(`${ORDINAL} or ${ORDINAL} level spell slot`, 'gi'),
    (m) => [Number(m[1]), Number(m[2])],
  ],
  // "a 6th-level or 7th-level spell slot"
  [
    new RegExp(`${ORDINAL}-level or ${ORDINAL}-level spell slot`, 'gi'),
    (m) => [Number(m[1]), Number(m[2])],
  ],
  // "a 7th level or higher spell slot", "an 8th-level or higher spell slot"
  [
    new RegExp(`${ORDINAL}(?:-level| level) or higher spell slot`, 'gi'),
    (m) => range(Number(m[1]), 9),
  ],
  // "a level 5-6 spell slot"
  [/level (\d)-(\d) spell slot/gi, (m) => range(Number(m[1]), Number(m[2]))],
  // "a level 7+ spell slot"
  [/level (\d)\+ spell slot/gi, (m) => range(Number(m[1]), 9)],
  // "use a 9th level spell slot"
  [new RegExp(`use an? ${ORDINAL}(?:-level| level) spell slot`, 'gi'), (m) => [Number(m[1])]],
  // "at 3rd level or higher"
  [new RegExp(`at ${ORDINAL} level or higher`, 'gi'), (m) => range(Number(m[1]), 9)],
  // "1d6 at 2nd level, 2d4 at 3rd level"
  [new RegExp(`at ${ORDINAL} level`, 'gi'), (m) => [Number(m[1])]],
  // "1d8 for a 4th level"
  [new RegExp(`for an? ${ORDINAL}(?:-level| level)`, 'gi'), (m) => [Number(m[1])]],
];

/**
 * The slot levels a text names ("using a 3rd- or 4th-level spell slot"), if it
 * names them in a way this reads; of several, the one nearest its end, since
 * that is the one nearest the tag that follows.
 */
export function slotLevelsOf(text: string): number[] | undefined {
  let nearest: { at: number; levels: number[] } | undefined;
  for (const [pattern, levels] of SLOT_PHRASES) {
    for (const m of text.matchAll(pattern)) {
      const at = m.index ?? 0;
      if (nearest === undefined || at > nearest.at) nearest = { at, levels: levels(m) };
    }
  }
  return nearest?.levels;
}

/** A slot phrase in a text: where it starts and ends, and the levels it names. */
interface SlotPhrase {
  at: number;
  end: number;
  levels: number[];
}

/** Every slot phrase in a text, by where it starts; at one start, in the patterns' order. */
function slotPhrasesIn(text: string): SlotPhrase[] {
  const phrases: SlotPhrase[] = [];
  for (const [pattern, levels] of SLOT_PHRASES) {
    for (const m of text.matchAll(pattern)) {
      const at = m.index ?? 0;
      phrases.push({ at, end: at + m[0].length, levels: levels(m) });
    }
  }
  // Stable, so phrases at one start keep the patterns' order.
  return phrases.sort((a, b) => a.at - b.at);
}

/** Where the clause right after a tag ends. */
const CLAUSE_BREAK = /[,;.]|\band\b/gi;

/**
 * The slots dice set outright apply at: those the clause right after the tag
 * names ("increases to 3d8 with a 3rd- or 4th-level spell slot"), else those
 * nearest before it in its sentence. `before` runs from the sentence's start to
 * the tag, `after` from the tag on.
 */
export function setDiceLevels(before: string, after: string): number[] | undefined {
  return slotLevelsOf(after.split(CLAUSE_BREAK)[0] ?? '') ?? slotLevelsOf(before);
}

/** "4, 6 and 8", "5 and 6", or "7 to 9" for a run of three or more. */
export function slotLevelsLabel(levels: readonly number[]): string {
  const sorted = [...levels].sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === undefined || last === undefined) return '';
  if (sorted.length >= 3 && last - first === sorted.length - 1) return `${first} to ${last}`;
  if (sorted.length === 1) return String(first);
  return `${sorted.slice(0, -1).join(', ')} and ${last}`;
}

/** "increases to", the longest words `setsDice` looks for, and the character before them. */
const SETS_DICE_LOOKBACK = 'increases to'.length + 1;

/**
 * Whether the words around a tag say it sets the dice outright: "the damage
 * increases to" before it, and no "for each slot level" after it, which makes
 * it a step after all.
 */
export function setsDice(before: string, after = ''): boolean {
  // Only the end of `before` can hold the words, so the pattern reads no
  // more: the whitespace that closes it, the words, and the one character
  // before them that `\b` looks at. Over the whole of `before`, a pattern
  // anchored at its end retried from every start, and a homebrew string full
  // of tags, read up to each one, cost time in its length squared.
  let end = before.length;
  while (end > 0 && /\s/.test(before.charAt(end - 1))) end--;
  const lead = before.slice(Math.max(0, end - SETS_DICE_LOOKBACK));
  return /\b(?:increases? to|becomes?)\s*$/i.test(lead) && !/^\s*for (?:each|every)\b/i.test(after);
}

/** A roll tag's dice, by kind, from text: `{@damage 3d6}`, `{@dice 1d8+3}`. */
const ROLL_TAG = /\{@(damage|dice) (\d{1,3})d(\d{1,3})([+-]\d{1,3})?\}/g;

/**
 * The one roll of a kind and die in the text, or undefined when there is none
 * or more than one: the upcast step needs to know which roll it grows. A tag
 * that names dice rather than rolls them ("both {@dice 1d8}s") is not a roll.
 */
export function onlyRoll(text: string, kind: 'damage' | 'dice', sides: string): string | undefined {
  return onlyRollOf(rollsByDie(text), kind, sides);
}

/** Every roll of a text, by kind and die (`damage|8`), as `onlyRoll` counts them. */
function rollsByDie(text: string): Map<string, Set<string>> {
  const byDie = new Map<string, Set<string>>();
  for (const m of text.matchAll(ROLL_TAG)) {
    const kind = m[1] === 'dice' ? 'dice' : 'damage';
    const end = (m.index ?? 0) + m[0].length;
    // The whole rest: the letter after an "s" may take two UTF-16 units.
    if (namesDice(kind, undefined, text.slice(end))) continue;
    const key = `${kind}|${m[3]}`;
    const rolls = byDie.get(key) ?? new Set<string>();
    rolls.add(`${m[2]}d${m[3]}${m[4] ?? ''}`);
    byDie.set(key, rolls);
  }
  return byDie;
}

function onlyRollOf(
  byDie: ReadonlyMap<string, ReadonlySet<string>>,
  kind: 'damage' | 'dice',
  sides: string,
): string | undefined {
  const rolls = byDie.get(`${kind}|${sides}`);
  return rolls?.size === 1 ? [...rolls][0] : undefined;
}

/** "for each slot level above 1st", "for every two slot levels above 2nd", "for each slot above the 1st". */
const PER_SLOT = 'for (?:each|every) (?:(two|2) )?(?:spell )?(?:slot )?(?:levels? )?above\\b';

/** "the damage increases by {@dice 1d6} for each slot level above 1st" (or every two slot levels). */
const UPCAST_STEP = new RegExp(
  `\\b(damage|healing)\\b[^.]{0,80}? increases? by \\{@(?:dice|damage) (\\d{1,3}d(\\d{1,3}))\\}(?: [a-z]{3,16} damage)?,? ${PER_SLOT}`,
  'i',
);

/** Slot level list string for a stride of 1 ("2-9") or 2 ("2,4,6,8"). */
function strideLevelList(spellLevel: number, stride: number, maxSlot = 9): string {
  if (stride <= 1) return `${spellLevel}-${maxSlot}`;
  const out: number[] = [];
  for (let l = spellLevel; l <= maxSlot; l += stride) out.push(l);
  return out.join(',');
}

/**
 * The upcast tag from the text alone, for a spell without one: "the damage
 * increases by 1d6 for each slot level above 1st" over the spell's one damage
 * roll of that die (`{@scaledamage 3d6|1-9|1d6}`), "for every two slot levels
 * above 2nd" (`{@scaledamage 3d6|2,4,6,8|1d6}`), or the healing over its one
 * roll (`{@scaledice 1d8|1-9|1d8}`). A text that caps the increase says nothing
 * reliable about the top slot, so it stays as it is.
 */
export function textUpcastTag(
  entries: unknown,
  higher: unknown,
  spellLevel: number,
): string | undefined {
  const higherText = entriesText(higher);
  if (/\bmaximum\b/i.test(higherText)) return undefined;
  // Two steps ("the initial damage increases by 1d8 and the later damage by 1d6") are more than one tag holds.
  if ((higherText.match(/ by \{@(?:dice|damage) /g) ?? []).length > 1) return undefined;
  const step = UPCAST_STEP.exec(higherText);
  if (step === null) return undefined;
  const healing = (step[1] ?? '').toLowerCase() === 'healing';
  const base = onlyRoll(entriesText(entries), healing ? 'dice' : 'damage', step[3] ?? '');
  if (base === undefined) return undefined;
  const stride = step[4] !== undefined ? 2 : 1;
  return `{@scale${healing ? 'dice' : 'damage'} ${base}|${strideLevelList(spellLevel, stride)}|${step[2]}}`;
}

/** One upcast step read from higher-level prose without a scale tag. */
export interface TextUpcastStep {
  bases: string[];
  levels: number[] | undefined;
  step: string;
  firstOnly: boolean;
}

/** Every roll in a text in order of appearance, skipping tags naming dice. */
function orderedRolls(
  text: string,
): Array<{ kind: 'damage' | 'dice'; expr: string; sides: string }> {
  const out: Array<{ kind: 'damage' | 'dice'; expr: string; sides: string }> = [];
  for (const m of text.matchAll(ROLL_TAG)) {
    const kind = m[1] === 'dice' ? 'dice' : 'damage';
    const end = (m.index ?? 0) + m[0].length;
    if (namesDice(kind, undefined, text.slice(end))) continue;
    out.push({ kind, expr: `${m[2]}d${m[3]}${m[4] ?? ''}`, sides: m[3] ?? '' });
  }
  return out;
}

const STEP_INCREASE_FLEX = new RegExp(
  `\\b(damage|healing)\\b[^.]{0,100}? increases? by \\{@(?:dice|damage) (\\d{1,3}d(\\d{1,3}))\\}[^.]{0,100}?${PER_SLOT}`,
  'i',
);
const STEP_ADDITIONAL = new RegExp(
  `\\b(?:roll|deals?)(?: an)? additional \\{@(?:dice|damage) (\\d{1,3}d(\\d{1,3}))\\}[^.]{0,80}?${PER_SLOT}`,
  'i',
);
const STEP_EXTRA_EQUALS = new RegExp(
  `\\bextra (damage|healing) equals \\{@(?:dice|damage) (\\d{1,3}d(\\d{1,3}))\\}[^.]{0,80}?${PER_SLOT}`,
  'i',
);
const MULTI_STEP_DICE = /(?:increases? by|and)\s+\{@(?:dice|damage) (\d{1,3}d(\d{1,3}))\}/gi;
const CAP_DICE =
  /\b((?:to a )?maximum(?: of)?|no more than|up to(?: a maximum of)?) \{@(?:dice|damage) (\d{1,3})d(\d{1,3})\}(?!\s+(?:additional\s+|more\s+)?(?:creatures?|targets?|allies|enemies|objects?|feet|miles|minutes?|hours?|days?|rounds?))/i;
const UNPARSED_CAP = /\b(?:to a maximum|maximum of|maximum\s+\d+d\d+)\b/i;
const PER_SLOT_RE = new RegExp(PER_SLOT, 'i');

interface ParsedCap {
  count?: number;
  sides?: string;
  strictMax: boolean;
  unparsed: boolean;
}

function parseCap(higherText: string): ParsedCap {
  const cap = CAP_DICE.exec(higherText);
  if (cap !== null) {
    return {
      count: Number(cap[2]),
      sides: cap[3],
      strictMax: !/^up to$/i.test(cap[1] ?? ''),
      unparsed: false,
    };
  }
  return {
    strictMax: false,
    // Only an unparsed dice cap ("to a maximum of ...", "maximum 6d10"), never
    // unrelated words like "maximum weight" (Catapult) or "hit point maximum".
    unparsed: UNPARSED_CAP.test(higherText),
  };
}

function levelsFor(spellLevel: number, stride: number, maxSlot = 9): number[] {
  const out: number[] = [];
  for (let l = spellLevel; l <= Math.min(9, maxSlot); l += stride) out.push(l);
  return out;
}

function cappedMaxSlot(
  cap: ParsedCap,
  base: string,
  step: string,
  spellLevel: number,
  stride: number,
  multi = false,
): number | undefined {
  if (cap.unparsed) return -1;
  if (cap.count === undefined || cap.sides === undefined) return undefined;
  const b = /^(\d+)d(\d+)/.exec(base);
  const s = /^(\d+)d(\d+)/.exec(step);
  if (b === null || s === null || s[2] !== b[2]) return cap.strictMax ? -1 : undefined;
  if (cap.sides !== b[2]) return cap.strictMax && !multi ? -1 : undefined;
  const diff = cap.count - Number(b[1]);
  const per = Number(s[1]);
  if (diff < 0 || per <= 0) return cap.strictMax ? -1 : undefined;
  return spellLevel + Math.floor(diff / per) * stride;
}

/**
 * Every upcast step read from higher-level prose without a scale tag: handles
 * single steps, every-two-slot-levels steps (Flame Blade, Spiritual Weapon),
 * multi-roll spells (Enervation, Storm Sphere, Melf's Acid Arrow), multi-step
 * sentences (Wall of Ice, Bigby's Hand, Hell's Lash), additional-dice wording
 * (Sleep, Color Spray, Ashardalon's Stride, Chaos Bolt), and capped increases.
 */
export function textUpcastSteps(
  entries: unknown,
  higher: unknown,
  spellLevel: number,
): TextUpcastStep[] {
  const higherText = entriesText(higher);
  if (higherText === '') return [];
  const mainText = entriesText(entries);
  const byDie = rollsByDie(mainText);
  const ordered = orderedRolls(mainText);
  const allDamage = new Set(ordered.filter((r) => r.kind === 'damage').map((r) => r.expr));
  const firstOnly = /\binitial (?:extra )?damage increases\b/i.test(higherText);
  const sentences = higherText.split(/(?<=\.)\s+/);
  // Follow-up cap sentence with no "for each/every" clause of its own.
  const trailingCapText = sentences.filter((s) => !PER_SLOT_RE.test(s)).join(' ');
  const fallbackCap = trailingCapText === '' ? undefined : parseCap(trailingCapText);
  const hasCap = (c: ParsedCap | undefined): c is ParsedCap =>
    c !== undefined && (c.unparsed || c.count !== undefined);

  // Pre-index ordered rolls by die sides so multi-step matching stays linear.
  const damageBySides = new Map<string, number[]>();
  const anyBySides = new Map<string, number[]>();
  for (let i = 0; i < ordered.length; i++) {
    const r = ordered[i];
    if (r === undefined) continue;
    const anyList = anyBySides.get(r.sides) ?? [];
    anyList.push(i);
    anyBySides.set(r.sides, anyList);
    if (r.kind === 'damage') {
      const dmgList = damageBySides.get(r.sides) ?? [];
      dmgList.push(i);
      damageBySides.set(r.sides, dmgList);
    }
  }

  const steps: TextUpcastStep[] = [];
  for (const sentence of sentences) {
    if (!PER_SLOT_RE.test(sentence)) continue;
    const ownCap = parseCap(sentence);
    const cap = hasCap(ownCap) ? ownCap : (fallbackCap ?? ownCap);

    // Check for multiple distinct increase steps in one sentence (Wall of Ice, Bigby's Hand, etc.).
    const multi = [...sentence.matchAll(MULTI_STEP_DICE)];
    if (multi.length >= 2 && /\bincreases? by\b/i.test(sentence)) {
      const lastMulti = multi[multi.length - 1];
      const afterMulti =
        lastMulti !== undefined
          ? sentence.slice((lastMulti.index ?? 0) + lastMulti[0].length)
          : sentence;
      const multiPerSlot = PER_SLOT_RE.exec(afterMulti) ?? PER_SLOT_RE.exec(sentence);
      const multiStride = multiPerSlot?.[1] !== undefined ? 2 : 1;
      const claimed = new Set<number>();
      const dmgCursor = new Map<string, number>();
      const anyCursor = new Map<string, number>();
      const nextUnclaimed = (
        buckets: Map<string, number[]>,
        cursors: Map<string, number>,
        sides: string,
      ): number => {
        const list = buckets.get(sides);
        if (list === undefined) return -1;
        let pos = cursors.get(sides) ?? 0;
        while (pos < list.length && claimed.has(list[pos] ?? -1)) pos++;
        cursors.set(sides, pos);
        return pos < list.length ? (list[pos] ?? -1) : -1;
      };
      let matchedAny = false;
      for (const m of multi) {
        const stepExpr = m[1] ?? '';
        const sides = m[2] ?? '';
        let idx = nextUnclaimed(damageBySides, dmgCursor, sides);
        if (idx === -1) idx = nextUnclaimed(anyBySides, anyCursor, sides);
        if (idx === -1) continue;
        claimed.add(idx);
        const base = ordered[idx]?.expr;
        if (base === undefined) continue;
        const maxSlot = cappedMaxSlot(cap, base, stepExpr, spellLevel, multiStride, true);
        if (maxSlot === -1) continue;
        steps.push({
          bases: [base],
          levels: levelsFor(spellLevel, multiStride, maxSlot),
          step: stepExpr,
          firstOnly: true,
        });
        matchedAny = true;
      }
      if (matchedAny) continue;
    }

    const mStep = STEP_INCREASE_FLEX.exec(sentence);
    const mAdd = mStep === null ? STEP_ADDITIONAL.exec(sentence) : null;
    const mExtra = mStep === null && mAdd === null ? STEP_EXTRA_EQUALS.exec(sentence) : null;
    const match = mStep ?? mAdd ?? mExtra;
    if (match === null) continue;

    const stride =
      (mStep !== null ? mStep[4] : mAdd !== null ? mAdd[3] : mExtra?.[4]) !== undefined ? 2 : 1;
    const healing =
      mStep !== null
        ? (mStep[1] ?? '').toLowerCase() === 'healing'
        : mExtra !== null
          ? (mExtra[1] ?? '').toLowerCase() === 'healing'
          : false;
    const stepExpr = (mAdd !== null ? mAdd[1] : match[2]) ?? '';
    const sides = (mAdd !== null ? mAdd[2] : match[3]) ?? '';
    const kind: 'damage' | 'dice' = healing ? 'dice' : 'damage';

    let bases = [...(byDie.get(`${kind}|${sides}`) ?? [])];
    if (bases.length === 0 && kind === 'damage') {
      bases = [...(byDie.get(`dice|${sides}`) ?? [])];
    }
    if (bases.length === 0 && !healing && allDamage.size === 1) {
      bases = [...allDamage];
    }
    if (bases.length === 0) continue;

    const maxSlot = cappedMaxSlot(cap, bases[0] ?? '', stepExpr, spellLevel, stride);
    if (maxSlot === -1) continue;
    steps.push({
      bases,
      levels: levelsFor(spellLevel, stride, maxSlot),
      step: stepExpr,
      firstOnly,
    });
  }
  return steps;
}

/** Dice a sentence sets for the slots it names: Shadow Blade's 3d8 at 3rd and 4th. */
export interface SetDice {
  /** The roll in the spell's own text that these dice replace. */
  base: string;
  levels: number[];
  expr: string;
}

/** A roll or scale tag: `{@damage 3d8}`, `{@scaledamage 1d4|3-9|2d4}`. */
const ROLL_OR_SCALE =
  /\{@(damage|dice|scaledamage|scaledice) ([^}|]{1,40})(?:\|([^}|]{1,40})\|([^}|]{1,40}))?(?:\|[^}]{0,40})?\}/gi;

/**
 * Every tag of the higher-level text that sets a roll's dice outright ("the
 * damage increases to {@damage 3d8}") for the slots its sentence names. A plain
 * roll replaces the spell's one roll of its kind and die; a scale tag names the
 * roll it replaces, and its last part is the new dice. A tag whose slots this
 * cannot read sets nothing.
 */
export function setDiceOf(entries: unknown, higher: unknown): SetDice[] {
  const main = entriesText(entries);
  // Read once, on the first tag that needs it, rather than once per tag.
  let mainRolls: Map<string, Set<string>> | undefined;
  let onlyByKind: Readonly<Record<'damage' | 'dice', string | undefined>> | undefined;
  const out: SetDice[] = [];
  for (const sentence of entriesText(higher).split(/(?<=\.)\s+/)) {
    let levelsAt: ((start: number, end: number) => number[] | undefined) | undefined;
    for (const m of sentence.matchAll(ROLL_OR_SCALE)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (!setsDice(sentence.slice(0, start), sentence.slice(end))) continue;
      levelsAt ??= setDiceLevelsIn(sentence);
      const levels = levelsAt(start, end);
      if (levels === undefined) continue;
      const first = (m[2] ?? '').replaceAll(' ', '');
      const scaled = m[4] !== undefined;
      const expr = scaled ? (m[4] ?? '').replaceAll(' ', '') : first;
      const sides = /d(\d{1,3})$/i.exec(expr)?.[1];
      const kind = /dice$/i.test(m[1] ?? '') ? 'dice' : 'damage';
      let base: string | undefined;
      if (scaled) base = first;
      else if (sides !== undefined) {
        if (mainRolls === undefined) {
          mainRolls = rollsByDie(main);
          const dmg = new Set<string>();
          const dice = new Set<string>();
          for (const [k, vals] of mainRolls) {
            const target = k.startsWith('damage|') ? dmg : dice;
            for (const v of vals) target.add(v);
          }
          onlyByKind = {
            damage: dmg.size === 1 ? [...dmg][0] : undefined,
            dice: dice.size === 1 ? [...dice][0] : undefined,
          };
        }
        base = onlyRollOf(mainRolls, kind, sides);
        // A spell whose set-dice changes the die size itself (Bone Claws 1d4 -> 1d6,
        // Veil of Bravery 1d6 -> 1d8) still maps when the new expr is a single die
        // and the main text has only one roll of that kind.
        if (base === undefined && /^\d{1,3}d\d{1,3}$/i.test(expr)) {
          base = onlyByKind?.[kind];
        }
      }
      if (base !== undefined && base !== expr) out.push({ base, levels, expr });
    }
  }
  return out;
}

/**
 * `setDiceLevels` for each tag of one sentence, by the tag's start and end.
 * The sentence's slot phrases and clause breaks are found once, and each tag
 * picks from them by place: read again up to and on from every tag, a long
 * homebrew sentence of many tags cost time in its length squared.
 */
function setDiceLevelsIn(sentence: string): (start: number, end: number) => number[] | undefined {
  const phrases = slotPhrasesIn(sentence);
  const starts = phrases.map((phrase) => phrase.at);
  const breaks = Array.from(sentence.matchAll(CLAUSE_BREAK), (m) => m.index ?? 0);
  // Of the phrases wholly between `from` and `to`, the one `slotLevelsOf`
  // takes from that stretch alone: the last to start, the earlier pattern's
  // on a tie. Because phrases are sorted stably by start and scanned backward,
  // ties at the same start resolve to the earlier pattern (same as `slotLevelsOf`).
  // Each tag gets its own copy of the levels, as it did when each read them afresh.
  const nearest = (from: number, to: number): number[] | undefined => {
    let best: SlotPhrase | undefined;
    for (let i = countBelow(starts, to) - 1; i >= 0; i--) {
      const phrase = phrases[i];
      if (phrase === undefined || phrase.at < from) break;
      if (best !== undefined && phrase.at < best.at) break;
      if (phrase.end <= to) best = phrase;
    }
    return best === undefined ? undefined : [...best.levels];
  };
  return (start, end) => {
    // `after.split(CLAUSE_BREAK)[0]`: the tag's closing brace is no word
    // character, so a break reads the same in the sentence as in `after`.
    const clauseEnd = breaks[countBelow(breaks, end)] ?? sentence.length;
    return nearest(end, clauseEnd) ?? nearest(0, start);
  };
}

/** How many of the ascending numbers are below `value`. */
function countBelow(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((sorted[mid] ?? value) < value) low = mid + 1;
    else high = mid;
  }
  return low;
}
