/**
 * 5etools `_copy` / `_mod` / `_versions` resolution.
 *
 * Tolerance is the design rule: unknown ops or unresolvable targets emit a
 * warning and leave the entity partially resolved (never throw). The dev-only
 * audit script (scripts/data-audit.ts) quantifies exactly what falls through
 * against the real pinned dataset.
 */

export type Entity = Record<string, unknown>;

export interface CopyModWarning {
  entity: string;
  message: string;
}

/**
 * `String(value)`, except that it cannot throw. Homebrew is anyone's JSON,
 * and `{"toString": 1}` is valid JSON that `String()` refuses with a
 * TypeError: from an identity or a warning message, that took down the
 * registry it was being added to.
 */
export function textOf(value: unknown): string {
  try {
    return String(value);
  } catch {
    return '?';
  }
}

/** `name|source`, lowercased: the 5etools identity convention. */
export function uidOf(e: Entity): string {
  return `${textOf(e.name ?? '?')}|${textOf(e.source ?? '?')}`.toLowerCase();
}

/**
 * Meta keys that do NOT carry over from a copy target unless `_preserve`d. A
 * change to the books gets them back from the entry it changes, since it is
 * that entry (`normalize.ts`).
 */
export const DELETE_ON_COPY = [
  'reprintedAs',
  '_versions',
  'srd',
  'srd52',
  'basicRules',
  'basicRules2024',
  'hasFluff',
  'hasFluffImages',
  'soundClip',
  'otherSources',
  'page',
  'alias',
] as const;

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

/**
 * `a.splice(at, remove, ...items)`, without passing the items as arguments:
 * a homebrew list can hold 200,000, and a call with that many arguments
 * overflows the stack (from about 100,000 here).
 */
function spliceIn(a: unknown[], at: number, remove: number, items: readonly unknown[]): void {
  const tail = a.splice(at);
  tail.splice(0, remove);
  // By a fixed count, so items that are `a` itself are put in once.
  const count = items.length;
  for (let i = 0; i < count; i++) a.push(items[i]);
  for (const x of tail) a.push(x);
}

function entryName(e: unknown): string | undefined {
  if (typeof e !== 'object' || e === null) return undefined;
  const n = (e as { name?: unknown }).name;
  return typeof n === 'string' ? n : undefined;
}

/**
 * A string two JSON values share exactly when 5etools'
 * `CollectionUtil.deepEquals` calls them equal: object keys in any order,
 * arrays in order. Comparing keys rather than pairs keeps a homebrew list of
 * n items against m existing ones linear instead of n times m.
 */
function deepKey(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(deepKey).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    const fields = Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${deepKey(o[k])}`);
    return `{${fields.join(',')}}`;
  }
  // JSON can hold -0, which 5etools' `Object.is` keeps apart from 0.
  if (Object.is(v, -0)) return '-0';
  return JSON.stringify(v) ?? 'undefined';
}

// ---------------------------------------------------------------------------
// replaceTxt: patterns that come from the data
// ---------------------------------------------------------------------------
//
// A `replaceTxt` pattern is written by whoever wrote the file, homebrew
// included, and runs on the main thread over every string of the entity on
// every registry rebuild. A regex cannot be interrupted once it starts, so a
// pattern that backtracks catastrophically (`(a+)+$` against a long run of
// "a") would freeze the app on every launch. The checks below refuse the
// shapes that backtrack badly and bound how much text any one pattern sees.
//
// The rule is a narrow safe subset rather than a list of known-bad shapes:
// at most one quantifier that can repeat (`*`, `+`, `{n,}`, `{n,m}` with
// m > n), a few optional atoms, and no repeated group that holds a quantifier
// or `|`. Two repeating quantifiers side by side (`\w+\w+x`, `.*.*q`) or a
// run of optional atoms (`.?.?.?…`) backtrack polynomially or exponentially
// on ordinary prose, inside a single string, where no length cap helps. One
// repeating quantifier is at worst quadratic in the string, so each string is
// charged its length squared against a budget shared by a whole homebrew
// merge, and strings are capped well above the longest official one (1,255).

/** Longest `replaceTxt` pattern accepted. Official data uses `Goblins`. */
export const MAX_MOD_PATTERN_LENGTH = 256;
/** Quantifiers that can match more than once (`*`, `+`, `{n,}`, `{n,m}`) one pattern may use. */
export const MAX_MOD_REPEATING_QUANTIFIERS = 1;
/** Optional atoms (`?`, `{0,1}`) one pattern may use. */
export const MAX_MOD_OPTIONAL_QUANTIFIERS = 4;
/** Strings longer than this are left as they are rather than searched. */
export const MAX_REPLACE_STRING_LENGTH = 4096;
/**
 * Work `replaceTxt` may do across one homebrew merge (or one lone operation):
 * each string costs its length, or its length squared under a repeating
 * quantifier, so about four maximal strings for a repeating pattern.
 */
export const MAX_REPLACE_WORK = 64_000_000;
/** Entities one base may expand into through `_versions`. Official max: 10. */
export const MAX_VERSIONS_PER_ENTITY = 64;
/**
 * Characters `_copy`, `_versions` and `replaceTxt` may build across one
 * homebrew merge (or one lone copy, expansion or operation), counted as JSON:
 * each copy its target, each version its base and every step its variables
 * make, each replacement the string it makes. A file is bounded, what it
 * builds was not: 200 copies of a 1 MB entry built 201 MB, 85 KB of variables
 * 80 MB, and 22 variables that name each other 4 MB from 639 characters, each
 * one more doubling it. All of v2.41.0 builds about 650,000 (copies 457,661,
 * versions 193,195) from 8.4 million; this is four of the largest homebrew
 * file the import takes (`IMPORT_LIMITS.maxTextLength`).
 */
export const MAX_BUILT_CHARS = 16_000_000;

const MOD_FLAGS = 'gimsuy';

interface GroupFrame {
  /** Any quantifier anywhere inside, nested groups included. */
  quantified: boolean;
  /** Any `|` anywhere inside, nested groups included. */
  alternates: boolean;
}

/**
 * Why `pattern` is unsafe to run on the main thread, or undefined if it is
 * not. Tokenizes rather than pattern-matching the source so escapes and
 * character classes are read as what they are: `\(\d+\)` is a literal
 * parenthesis around one quantifier, not a quantified group.
 */
function unsafeModPattern(pattern: string): string | undefined {
  if (pattern.length > MAX_MOD_PATTERN_LENGTH) {
    return `pattern longer than ${MAX_MOD_PATTERN_LENGTH} characters`;
  }
  const stack: GroupFrame[] = [{ quantified: false, alternates: false }];
  const top = (): GroupFrame => stack[stack.length - 1] as GroupFrame;
  // The group that just closed, while the next token could still quantify it.
  let closed: GroupFrame | undefined;
  let repeating = 0;
  let optional = 0;
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i];
    if (c === '\\') {
      const next = pattern[i + 1] ?? '';
      if (/[1-9]/.test(next) || (next === 'k' && pattern[i + 2] === '<')) {
        return 'backreference';
      }
      closed = undefined;
      i += 2;
      continue;
    }
    if (c === '[') {
      // A class is one atom whatever is inside; it ends at the first `]` that
      // is not escaped.
      i++;
      while (i < pattern.length && pattern[i] !== ']') i += pattern[i] === '\\' ? 2 : 1;
      closed = undefined;
      i++;
      continue;
    }
    if (c === '(') {
      stack.push({ quantified: false, alternates: false });
      closed = undefined;
      i++;
      // Group prefixes are not quantifiers: `(?:`, `(?=`, `(?!`, `(?<=`,
      // `(?<!` and `(?<name>`.
      if (pattern[i] === '?') {
        i++;
        if (pattern[i] === '<' && pattern[i + 1] !== '=' && pattern[i + 1] !== '!') {
          while (i < pattern.length && pattern[i] !== '>') i++;
        } else if (pattern[i] === '<') {
          i++;
        }
        i++;
      }
      continue;
    }
    if (c === ')') {
      if (stack.length === 1) return 'unbalanced parenthesis';
      const frame = stack.pop() as GroupFrame;
      const parent = top();
      parent.quantified ||= frame.quantified;
      parent.alternates ||= frame.alternates;
      closed = frame;
      i++;
      continue;
    }
    if (c === '|') {
      top().alternates = true;
      closed = undefined;
      i++;
      continue;
    }
    const brace = c === '{' ? /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i)) : null;
    if (c === '*' || c === '+' || c === '?' || brace !== null) {
      // The least and most times the atom may match: `?` zero or once, `{n}`
      // exactly n, `{n,m}` n to m, `*`, `+` and `{n,}` without limit.
      let min = c === '+' ? 1 : 0;
      let max = 1;
      if (c === '*' || c === '+') max = Number.POSITIVE_INFINITY;
      else if (brace !== null) {
        min = Number(brace[1]);
        if (brace[2] === undefined) max = min;
        else max = brace[3] === '' ? Number.POSITIVE_INFINITY : Number(brace[3]);
      }
      // Only a group that can match more than once multiplies the ways a run
      // can be split between its inner and outer repeats.
      if (max > 1 && closed !== undefined && (closed.quantified || closed.alternates)) {
        return 'quantified group containing a quantifier or alternation';
      }
      // A fixed count (`{3}`) is plain repetition and never backtracks.
      if (max > 1 && max > min && ++repeating > MAX_MOD_REPEATING_QUANTIFIERS) {
        return `more than ${MAX_MOD_REPEATING_QUANTIFIERS} repeating quantifier`;
      }
      if (max === 1 && min === 0 && ++optional > MAX_MOD_OPTIONAL_QUANTIFIERS) {
        return `more than ${MAX_MOD_OPTIONAL_QUANTIFIERS} optional atoms`;
      }
      top().quantified = true;
      closed = undefined;
      i += brace !== null ? brace[0].length : 1;
      // A lazy suffix belongs to this quantifier.
      if (pattern[i] === '?') i++;
      continue;
    }
    closed = undefined;
    i++;
  }
  return stack.length === 1 ? undefined : 'unbalanced parenthesis';
}

/** Whether a compiled-safe pattern repeats, so it is charged quadratically. */
function repeats(pattern: string): boolean {
  return /(^|[^\\])([*+]|\{\d+,\d*\})/.test(pattern);
}

/**
 * Compile a `replaceTxt` pattern, or say why it was refused. Flags follow
 * 5etools (`DataUtil.generic._getRegexFromReplaceModInfo`): the replacement is
 * always global, with the file's own flags added, filtered to the ones a
 * replace can use and de-duplicated so `"gi"` cannot become an invalid `"ggi"`.
 */
export function compileModRegex(pattern: string, flags?: unknown): RegExp | { reason: string } {
  const reason = unsafeModPattern(pattern);
  if (reason !== undefined) return { reason };
  const wanted = typeof flags === 'string' ? flags : '';
  const kept = [...MOD_FLAGS].filter((f) => f === 'g' || wanted.includes(f)).join('');
  try {
    return new RegExp(pattern, kept);
  } catch (err) {
    return { reason: String(err) };
  }
}

interface ReplaceBudget {
  left: number;
  skippedLong: number;
  exhausted: boolean;
  /** Characters `_copy` and `_versions` may still build; see {@link MAX_BUILT_CHARS}. */
  buildLeft: number;
  /** Each copy target's JSON length, measured once: a file can copy one target thousands of times. */
  sizes: WeakMap<object, number>;
}

const freshBudget = (): ReplaceBudget => ({
  left: MAX_REPLACE_WORK,
  skippedLong: 0,
  exhausted: false,
  buildLeft: MAX_BUILT_CHARS,
  sizes: new WeakMap(),
});

/**
 * The budget every `replaceTxt` in the current merge draws on. One per
 * operation let a file with many operations, or many entities and versions,
 * add up to seconds on the main thread; see {@link withReplaceBudget}.
 */
let sharedBudget: ReplaceBudget | undefined;

/**
 * Run `fn` with one `replaceTxt` budget, and one for what `_copy` and
 * `_versions` build, shared by everything it applies. The homebrew merge wraps
 * its whole run in this.
 */
export function withReplaceBudget<T>(fn: () => T): T {
  const outer = sharedBudget;
  sharedBudget = freshBudget();
  try {
    return fn();
  } finally {
    sharedBudget = outer;
  }
}

/**
 * What 5etools tests a `replaceArr` regex against: an entry's name when it is
 * truthy (as text), otherwise the entry itself when it is a plain string.
 */
function regexSearchText(e: unknown): string | undefined {
  if (typeof e === 'string') return e;
  if (typeof e !== 'object' || e === null) return undefined;
  const name = (e as { name?: unknown }).name;
  return name ? textOf(name) : undefined;
}

/** The budget to charge: the merge's shared one, or a fresh one for a lone operation. */
function currentBudget(): ReplaceBudget {
  return sharedBudget ?? freshBudget();
}

/**
 * The key never copied from the data into an object: `__proto__` from
 * `JSON.parse` is an ordinary own key, but assigning it sets the prototype of
 * the object it lands on, so a homebrew `_mod` gave an entity inherited fields
 * that no copy or save of it shows.
 */
const PROTO_KEY = '__proto__';

/** Why `chars` more may not be built, or undefined when the budget allows it (and is charged). */
function chargeBuild(chars: number, budget: ReplaceBudget): string | undefined {
  if (chars > budget.buildLeft) {
    return `it would build more than the ${MAX_BUILT_CHARS} characters one merge may`;
  }
  budget.buildLeft -= chars;
  return undefined;
}

/**
 * `value` as JSON, in characters: about what a deep copy of it builds.
 * Measured once per budget, since one target can be copied thousands of times.
 */
function sizeOf(value: object, budget: ReplaceBudget): number {
  const known = budget.sizes.get(value);
  if (known !== undefined) return known;
  const size = JSON.stringify(value)?.length ?? 0;
  budget.sizes.set(value, size);
  return size;
}

/**
 * Why a `replaceTxt` replacement is refused, or undefined. "$`" and "$'" put
 * in all the text before or after each match, so a pattern that matches
 * everywhere made a string its length squared; a replacement longer than any
 * string it may search does the same. The books' longest is 22 characters,
 * and none uses either.
 */
function unsafeReplacement(w: string): string | undefined {
  if (w.length > MAX_REPLACE_STRING_LENGTH) {
    return `a replacement longer than ${MAX_REPLACE_STRING_LENGTH} characters`;
  }
  if (/\$[`']/.test(w)) return "a replacement that repeats the text around each match ($` or $')";
  return undefined;
}

/**
 * Charge searching `text` once against `budget`, or say it may not be
 * searched: too long, or the budget is spent.
 */
function chargeText(text: string, budget: ReplaceBudget, quadratic: boolean): boolean {
  if (text.length > MAX_REPLACE_STRING_LENGTH) {
    budget.skippedLong++;
    return false;
  }
  const cost = quadratic ? text.length * text.length : text.length;
  if (cost > budget.left) {
    budget.exhausted = true;
    return false;
  }
  budget.left -= cost;
  return true;
}

function replaceTextDeep(
  v: unknown,
  re: RegExp,
  w: string,
  budget: ReplaceBudget,
  quadratic: boolean,
): unknown {
  if (typeof v === 'string') {
    if (!chargeText(v, budget, quadratic)) return v;
    const out = v.replace(re, w);
    if (out === v) return out;
    // What it builds is charged too. Past the budget the text stays as it
    // was, and so does every later replacement in the merge.
    if (chargeBuild(out.length, budget) !== undefined) {
      budget.left = 0;
      budget.exhausted = true;
      return v;
    }
    return out;
  }
  if (Array.isArray(v)) return v.map((x) => replaceTextDeep(x, re, w, budget, quadratic));
  if (typeof v === 'object' && v !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (k === PROTO_KEY) continue;
      out[k] = replaceTextDeep(val, re, w, budget, quadratic);
    }
    return out;
  }
  return v;
}

/** Apply a `_mod` block to `target` in place. */
export function applyMod(
  target: Entity,
  mod: Record<string, unknown>,
  warn: (message: string) => void,
): void {
  const isOp = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && typeof (v as { mode?: unknown }).mode === 'string';

  for (const [prop, rawOps] of Object.entries(mod)) {
    if (prop === '*') {
      warn('unsupported wildcard _mod prop "*"');
      continue;
    }
    if (prop === PROTO_KEY) {
      warn(`unsupported _mod prop "${PROTO_KEY}"`);
      continue;
    }
    // A value that isn't an op (or an array of ops) is a plain property set.
    const ops = Array.isArray(rawOps) ? rawOps : [rawOps];
    if (!ops.every(isOp)) {
      target[prop] = rawOps;
      continue;
    }
    for (const o of ops) {
      const mode = o.mode as string;
      const arr = (): unknown[] => {
        const cur = target[prop];
        if (Array.isArray(cur)) return cur;
        const fresh: unknown[] = [];
        target[prop] = fresh;
        return fresh;
      };
      switch (mode) {
        case 'appendArr':
          spliceIn(arr(), Number.POSITIVE_INFINITY, 0, asArray(o.items));
          break;
        case 'appendIfNotExistsArr': {
          // As in 5etools: each item is checked against what the array held
          // before, not against the other items.
          const a = arr();
          const present = new Set(a.map(deepKey));
          spliceIn(
            a,
            a.length,
            0,
            asArray(o.items).filter((x) => !present.has(deepKey(x))),
          );
          break;
        }
        case 'prependArr':
          spliceIn(arr(), 0, 0, asArray(o.items));
          break;
        case 'insertArr': {
          const a = arr();
          const idx = typeof o.index === 'number' ? o.index : a.length;
          spliceIn(a, idx, 0, asArray(o.items));
          break;
        }
        case 'removeArr': {
          const a = arr();
          if (o.names !== undefined) {
            const names = new Set(asArray(o.names).map(textOf));
            for (let i = a.length - 1; i >= 0; i--) {
              const n = entryName(a[i]);
              if (n !== undefined && names.has(n)) a.splice(i, 1);
            }
          } else if (o.items !== undefined) {
            // rare form: remove by exact item (string entries)
            const items = new Set(asArray(o.items).map((x) => JSON.stringify(x)));
            for (let i = a.length - 1; i >= 0; i--) {
              if (items.has(JSON.stringify(a[i]))) a.splice(i, 1);
            }
          } else if (typeof o.index === 'number') {
            a.splice(o.index, 1);
          } else {
            warn(`removeArr without names/items/index on "${prop}"`);
          }
          break;
        }
        case 'replaceArr': {
          const a = arr();
          const replace = o.replace;
          let idx = -1;
          if (typeof replace === 'string') {
            idx = a.findIndex((e) => entryName(e) === replace || e === replace);
          } else if (
            typeof replace === 'object' &&
            replace !== null &&
            typeof (replace as { regex?: unknown }).regex === 'string' &&
            // 5etools tests `replace.regex` for truth, so an empty one is absent.
            (replace as { regex: string }).regex !== ''
          ) {
            // As in 5etools: the first entry whose name, or which as a plain
            // string itself, the pattern matches. The pattern comes from the
            // data, so it passes the same safety check and draws on the same
            // work budget as `replaceTxt`.
            const { regex, flags } = replace as { regex: string; flags?: unknown };
            const compiled = compileModRegex(regex, flags);
            if (!(compiled instanceof RegExp)) {
              warn(`replaceArr pattern refused on "${prop}" (${compiled.reason}); left unchanged`);
              break;
            }
            // `compileModRegex` always adds `g`, which `replaceTxt` needs and a
            // search does not: 5etools builds this one from the file's flags alone.
            const re = new RegExp(compiled.source, compiled.flags.replace('g', ''));
            const budget = currentBudget();
            const quadratic = repeats(regex);
            let stopped: string | undefined;
            for (let i = 0; i < a.length; i++) {
              const text = regexSearchText(a[i]);
              if (text === undefined) continue;
              // An entry it cannot read might be the first match, so the
              // search ends there: going on could replace a later entry.
              if (!chargeText(text, budget, quadratic)) {
                stopped =
                  text.length > MAX_REPLACE_STRING_LENGTH
                    ? `an entry over ${MAX_REPLACE_STRING_LENGTH} characters`
                    : 'the end of the work budget';
                break;
              }
              if (re.test(text)) {
                idx = i;
                break;
              }
            }
            if (stopped !== undefined) {
              warn(`replaceArr search on "${prop}" stopped at ${stopped}; left unchanged`);
              break;
            }
          } else if (
            typeof replace === 'object' &&
            replace !== null &&
            typeof (replace as { index?: unknown }).index === 'number'
          ) {
            idx = (replace as { index: number }).index;
          }
          if (idx >= 0 && idx < a.length) {
            spliceIn(a, idx, 1, asArray(o.items));
          } else {
            warn(`replaceArr target not found on "${prop}": ${JSON.stringify(replace)}`);
          }
          break;
        }
        case 'replaceTxt': {
          const re = compileModRegex(textOf(o.replace), o.flags);
          if (!(re instanceof RegExp)) {
            warn(`replaceTxt pattern refused on "${prop}" (${re.reason}); left unchanged`);
            break;
          }
          const unsafe = unsafeReplacement(textOf(o.with ?? ''));
          if (unsafe !== undefined) {
            warn(`replaceTxt replacement refused on "${prop}" (${unsafe}); left unchanged`);
            break;
          }
          const budget = currentBudget();
          const skippedBefore = budget.skippedLong;
          const wasExhausted = budget.exhausted;
          target[prop] = replaceTextDeep(
            target[prop],
            re,
            textOf(o.with ?? ''),
            budget,
            repeats(textOf(o.replace)),
          );
          const skipped = budget.skippedLong - skippedBefore;
          if (skipped > 0) {
            warn(
              `replaceTxt skipped ${skipped} string(s) over ${MAX_REPLACE_STRING_LENGTH} characters on "${prop}"`,
            );
          }
          if (budget.exhausted && !wasExhausted) {
            warn(`replaceTxt work budget used up on "${prop}"; later replacements left unchanged`);
          }
          break;
        }
        default:
          warn(`unknown _mod mode "${mode}" on "${prop}"`);
      }
    }
  }
}

export interface CopyRef extends Entity {
  name?: string;
  source?: string;
  _mod?: Record<string, unknown>;
  _preserve?: Record<string, unknown>;
}

/**
 * Copy `target` into `e` by `e._copy` (its `_mod`, `_preserve`), in place. Throws
 * when the copy machinery cannot read what `e` holds, and `e` may then be partly
 * changed (the lists it shares with the copy), so call it on a clone to drop.
 * Throws too, changing nothing, when copying `target` would build more than
 * the merge has left to build ({@link MAX_BUILT_CHARS}).
 */
export function applyCopy(
  e: Entity,
  target: Entity,
  warnings: CopyModWarning[],
  label: string,
): void {
  const copy = e._copy as CopyRef;
  const preserve = (copy._preserve ?? {}) as Record<string, unknown>;
  const budget = currentBudget();
  const over = chargeBuild(sizeOf(target, budget), budget);
  if (over !== undefined) throw new Error(over);
  const base = structuredClone(target);
  for (const key of DELETE_ON_COPY) {
    if (!preserve[key] && !preserve['*']) delete base[key];
  }
  // Ours, not 5etools keys, so `_preserve` has no say: they describe the book
  // the target sits in, and the name it prints it under (`bookName`, where the
  // registry shows the free rules' name), which are not a copy's.
  delete base.bookEdition;
  delete base.bookName;
  const own: Entity = { ...e };
  delete own._copy;
  const merged: Entity = { ...base, ...own };
  if (copy._mod && typeof copy._mod === 'object') {
    applyMod(merged, copy._mod, (message) =>
      warnings.push({ entity: uidOf(e), message: `${label}: ${message}` }),
    );
  }
  // Replace contents in place so references held elsewhere stay valid.
  for (const k of Object.keys(e)) delete e[k];
  for (const [k, v] of Object.entries(merged)) if (k !== PROTO_KEY) e[k] = v;
}

/**
 * Resolve every `_copy` in `entities` (mutating in place). `lookup` receives
 * the copy ref and must find the target entity: callers own the key scheme
 * (subraces match on raceName/raceSource too, subclasses on className, …).
 * Copy-of-copy chains resolve via fixed-point iteration; cycles and missing
 * targets end up as warnings with `_copy` stripped.
 *
 * An entry whose target has its own `_copy` waits for that copy. If the
 * target's copy never resolves, the entry stays unresolved as well, rather
 * than copying a half-built target. `mergeHomebrew` resolves every homebrew
 * file of a type in one call, so this now holds across files too: a file that
 * copies another file's broken entry is reported as unresolved, where it used
 * to copy that entry as it stood when the copying file came later.
 */
export function resolveCopies(
  entities: Entity[],
  lookup: (copy: CopyRef, self: Entity) => Entity | undefined,
  label: string,
): CopyModWarning[] {
  const warnings: CopyModWarning[] = [];
  /** Give up on one entity's copy, keeping the entity as it stands. */
  const skip = (e: Entity, why: string) => {
    warnings.push({ entity: uidOf(e), message: `${label}: ${why}` });
    delete e._copy;
  };
  const pending: Entity[] = [];
  /** Entities whose copy threw: kept as they stood, which is not what they copy. */
  const failed = new Set<Entity>();
  for (const e of entities) {
    if (e._copy === undefined) continue;
    // Homebrew is anyone's JSON. A `_copy` that is not a reference at all
    // (null, a string, a list) used to throw out of the lookup, and with it
    // the whole registry: every page, for one malformed entry.
    if (e._copy === null || typeof e._copy !== 'object' || Array.isArray(e._copy)) {
      skip(e, `malformed _copy ${JSON.stringify(e._copy)}`);
      continue;
    }
    pending.push(e);
  }
  let progress = true;
  while (pending.length > 0 && progress) {
    progress = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      const e = pending[i] as Entity;
      const copy = e._copy as CopyRef;
      try {
        const target = lookup(copy, e);
        // A target whose own copy failed is a stub of what it meant to be, so
        // a copy of it waits, as on a target not yet resolved, and ends unresolved.
        if (target === undefined || target._copy !== undefined || failed.has(target)) continue;
        applyCopy(e, target, warnings, label);
      } catch (err) {
        // Same reasoning one level down: whatever this entry holds that the
        // copy machinery cannot handle costs this entry its copy, not the
        // registry its existence.
        skip(e, `could not resolve _copy: ${err instanceof Error ? err.message : String(err)}`);
        failed.add(e);
      }
      pending.splice(i, 1);
      progress = true;
    }
  }
  for (const e of pending) {
    const c = e._copy as CopyRef;
    warnings.push({
      entity: uidOf(e),
      message: `${label}: unresolved _copy target ${textOf(c?.name)}|${textOf(c?.source)}`,
    });
    delete e._copy;
  }
  return warnings;
}

/**
 * `template` with each `{{name}}` of `vars` put in, in order, so a value that
 * names a later variable has that one put in too. Throws, before building it,
 * when the result would be longer than `budget` has left: a long value in many
 * places, or values that name each other, multiply far past the file's size.
 */
function substituteVariables(
  template: Entity,
  vars: Record<string, unknown>,
  budget: ReplaceBudget,
): Entity {
  // Every step is charged, not only the last: values that double and then
  // collapse to nothing build a great deal on the way to a short result.
  const pay = (chars: number) => {
    if (chargeBuild(chars, budget) !== undefined) {
      throw new Error(
        `its variables would build more than the ${MAX_BUILT_CHARS} characters one merge may`,
      );
    }
  };
  let json = JSON.stringify(template);
  pay(json.length);
  for (const [k, val] of Object.entries(vars)) {
    // Escaped for where it lands, inside a JSON string: spliced in raw, a
    // value with a quote or a backslash in it (`Red "Classic"`) broke the
    // document and threw out of the parse below.
    const value = JSON.stringify(textOf(val)).slice(1, -1);
    const placeholder = `{{${k}}}`;
    const parts = json.split(placeholder);
    pay(json.length + (parts.length - 1) * (value.length - placeholder.length));
    json = parts.join(value);
  }
  return JSON.parse(json) as Entity;
}

function buildVersion(
  base: Entity,
  v: Entity,
  warn: (message: string) => void,
  raceTraits?: readonly unknown[],
): Entity {
  const clone = structuredClone(base);
  delete clone._versions;
  const overlay: Entity = { ...v };
  delete overlay._mod;
  delete overlay._abstract;
  delete overlay._implementations;
  const merged: Entity = { ...clone, ...overlay, _versionOf: uidOf(base) };
  const mod = v._mod;
  if (mod !== null && typeof mod === 'object') {
    const ops = mod as Record<string, unknown>;
    if (raceTraits !== undefined && ops.entries !== undefined) {
      applySubraceMod(merged, ops, raceTraits, warn);
    } else {
      applyMod(merged, ops, warn);
    }
  }
  return merged;
}

/** How 5etools matches a trait to the name in `data.overwrite`. */
const traitKey = (name: string) => name.toLowerCase().trim();

function overwriteOf(entry: unknown): string | undefined {
  if (typeof entry !== 'object' || entry === null) return undefined;
  const data = (entry as { data?: unknown }).data;
  if (typeof data !== 'object' || data === null) return undefined;
  const name = (data as { overwrite?: unknown }).overwrite;
  return typeof name === 'string' ? name : undefined;
}

/**
 * A subrace version's `_mod`, applied as 5etools applies it: to the race and
 * subrace merged into one (`Renderer.race._getMergedSubrace`), where a subrace
 * trait with `data.overwrite` takes the place of the race trait it names and
 * the subrace's other traits follow the race's. So the Dragonborn colours'
 * "remove Draconic Ancestry" and "replace Breath Weapon" reach the race's own
 * traits. The sheet shows the race and the subrace apart, so the version keeps
 * its own traits and those the mod brings or rewrites, and `_raceTraitsRemoved`
 * names the race traits the merged result no longer holds as printed, for the
 * race's card to leave out.
 */
function applySubraceMod(
  version: Entity,
  mod: Record<string, unknown>,
  raceTraits: readonly unknown[],
  warn: (message: string) => void,
): void {
  const race = structuredClone([...raceTraits]);
  const entries: unknown[] = [...race];
  for (const entry of Array.isArray(version.entries) ? version.entries : []) {
    const over = overwriteOf(entry);
    const at =
      over === undefined
        ? -1
        : entries.findIndex((e) => {
            const name = entryName(e);
            return name !== undefined && traitKey(name) === traitKey(over);
          });
    if (at === -1) entries.push(entry);
    else entries[at] = entry;
  }
  const { entries: entryOps, ...rest } = mod;
  const target: Entity = { entries };
  applyMod(target, { entries: entryOps }, warn);
  applyMod(version, rest, warn);
  // A race trait the result still holds as printed stays the race's. Traits
  // are compared as JSON, since `replaceTxt` copies every trait it reads, and
  // equal ones are matched by count.
  const unmatched = new Map<string, number>();
  for (const e of race) {
    const key = JSON.stringify(e);
    unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
  }
  const mine: unknown[] = [];
  for (const e of Array.isArray(target.entries) ? target.entries : []) {
    const key = JSON.stringify(e);
    const left = unmatched.get(key) ?? 0;
    if (left > 0) unmatched.set(key, left - 1);
    else mine.push(e);
  }
  version.entries = mine;
  const removed = race.flatMap((e) => {
    const key = JSON.stringify(e);
    const left = unmatched.get(key) ?? 0;
    if (left === 0) return [];
    unmatched.set(key, left - 1);
    const name = entryName(e);
    return name === undefined ? [] : [name];
  });
  if (removed.length > 0) version._raceTraitsRemoved = removed;
}

/**
 * Expand `_versions` into standalone selectable entities (e.g. Aasimar's three
 * Celestial Revelations, Dragonborn's `_abstract`/`_implementations` colors).
 * The base entity keeps `_versions` untouched; returned entities carry
 * `_versionOf` pointing at the base uid. A subrace's versions take the traits
 * of its race (`raceTraits`), since their `_mod` is written against the two
 * merged (see {@link applySubraceMod}).
 */
export function expandVersions(
  base: Entity,
  warnings: CopyModWarning[],
  raceTraits?: readonly unknown[],
): Entity[] {
  const versions = base._versions;
  if (!Array.isArray(versions)) return [];
  const warn = (message: string) =>
    warnings.push({ entity: uidOf(base), message: `versions: ${message}` });
  const out: Entity[] = [];
  // Each version deep-copies the base, and a subrace's the race's traits too.
  const budget = currentBudget();
  /**
   * Charge one version's copies before building it, or throw. Measured on the
   * first, inside its `tryVersion`, so a subrace with no versions measures
   * nothing, and once per budget, so its race's traits are measured once.
   */
  const charge = () => {
    const perVersion =
      sizeOf(base, budget) + (raceTraits === undefined ? 0 : sizeOf(raceTraits, budget));
    const over = chargeBuild(perVersion, budget);
    if (over !== undefined) throw new Error(over);
  };
  // Each version is a deep copy of the base, so a short file listing many
  // implementations multiplies into far more than its own size. The structural
  // limits bound the file, not that product; this bounds the product.
  if (countVersions(versions) > MAX_VERSIONS_PER_ENTITY) {
    warn(`more than ${MAX_VERSIONS_PER_ENTITY} versions; the rest are ignored`);
  }
  const full = (): boolean => out.length >= MAX_VERSIONS_PER_ENTITY;
  // One version that cannot be built costs that version, not the entity's
  // others, and not the registry they are being added to.
  const tryVersion = (build: () => void) => {
    try {
      build();
    } catch (err) {
      warn(`a version could not be built: ${err instanceof Error ? err.message : textOf(err)}`);
    }
  };
  expand: for (const raw of versions) {
    if (raw === null || typeof raw !== 'object') continue;
    if (full()) break;
    const v = raw as Entity;
    if (v._abstract !== undefined && Array.isArray(v._implementations)) {
      const abstract = v._abstract as Entity;
      for (const implRaw of v._implementations) {
        if (implRaw === null || typeof implRaw !== 'object') continue;
        if (full()) break expand;
        const impl = implRaw as Entity;
        tryVersion(() => {
          const vars = (impl._variables ?? {}) as Record<string, unknown>;
          charge();
          const materialized = substituteVariables(abstract, vars, budget);
          const overlay: Entity = { ...impl };
          delete overlay._variables;
          out.push(buildVersion(base, { ...materialized, ...overlay }, warn, raceTraits));
        });
      }
    } else {
      tryVersion(() => {
        charge();
        out.push(buildVersion(base, v, warn, raceTraits));
      });
    }
  }
  return out;
}

/** How many entities `_versions` asks for, counted without building any. */
function countVersions(versions: unknown[]): number {
  let n = 0;
  for (const raw of versions) {
    if (raw === null || typeof raw !== 'object') continue;
    const v = raw as Entity;
    if (v._abstract !== undefined && Array.isArray(v._implementations)) {
      n += v._implementations.filter((i) => i !== null && typeof i === 'object').length;
    } else {
      n++;
    }
  }
  return n;
}
