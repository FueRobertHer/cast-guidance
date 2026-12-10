/**
 * Which roll chips in tagged rules text are a heal (DS-001), read from the
 * clause around each one. No React here, so a release scan can run it.
 */
import type { EntryToken } from '../tags';
import { tagWords } from './plainText';

/** The tags whose chip is drawn as a heal when its clause says so. */
const READS_HEAL: ReadonlySet<string> = new Set(['dice', 'scaledice']);

/**
 * The words a clause reads through a token, or undefined where the token ends
 * it. The 2024 books tag "Hit Points" as a rules term ("regains a number of
 * {@variantrule Hit Points|XPHB} equal to {@dice 2d8}"), so a clause reads
 * through that tag as its words. Any other tag ends it, as a roll chip, a
 * name or a condition starts something else: in "You regain {@dice 1d6} hit
 * points and the target takes {@dice 1d6} necrotic damage", the second die is
 * no heal.
 */
function readThrough(t: EntryToken): string | undefined {
  if (t.kind === 'text') return t.text;
  const shown = tagWords(t.tag, t.args);
  return shown.length < 20 && /^\s*hit points?\s*$/i.test(shown) ? shown : undefined;
}

/**
 * A spell "that deals damage or restores hit points", whose die then adds to
 * either (Spiritual Focus, Enhanced Bond): "damage", then "or" or "and" and
 * "restore(s)" a few words on. Its "restores" names the spell, not what the
 * die does, so it is not read when the hit points it restores come before
 * the die too. A "regain" after it still is.
 */
const DAMAGE_OR_RESTORE = /\bdamage[sd]?\b[^.]{0,20}?\b(?:or|and) restores?\b/gi;

/**
 * Dice that grow "the damage and healing" (Land's Aid, Holy Nova's upcast),
 * "the extra damage or healing" (Entropic Embrace) or "the healing or damage"
 * (Cauterizing Flames) add to both, so that "healing" is not read: the
 * owner's call, 2026-12-09. Only "and" or "or", and a "the", may come between
 * the two words: "the damage increases by 1, and the healing increases by
 * {@dice 1d6}" is a heal, and so is "deals no damage and the healing it grants
 * increases by {@dice 1d8}". A "regain" or "restore" ahead of the dice is
 * still read.
 */
const DAMAGE_OR_HEALING =
  /(?<!\bno )\bdamage (?:or|and) (?:the )?healing\b|\bhealing (?:or|and) (?:the )?damage\b/gi;

/**
 * `lead` without the heal words that name damage and healing both. "healing"
 * goes to as many spaces, so the gap the guard below allows stays as written.
 */
function withoutMixedWords(lead: string): string {
  const named = lead.replace(DAMAGE_OR_HEALING, (phrase: string) =>
    phrase.replace(/\bhealing\b/gi, (word: string) => ' '.repeat(word.length)),
  );
  const hitPoints = named.toLowerCase().lastIndexOf('hit point');
  if (hitPoints === -1) return named;
  return named.replace(DAMAGE_OR_RESTORE, (phrase: string, at: number) =>
    at + phrase.length <= hitPoints ? phrase.replace(/restores?$/i, ' ') : phrase,
  );
}

/**
 * "restore(s)" with "hit point(s)" up to 120 characters on, as the Play tab
 * reads it (`healingWords` in features/sheet/spellRolls.ts): the gap leaves
 * room for the dice and a tag ("restore {@dice 2d6} {@variantrule Hit
 * Points|XPHB}"). A clause holds no full stop, so the gap is plain.
 */
const RESTORES_HIT_POINTS = /\brestores?\b[^.]{0,120}?\bhit points?\b/i;

/**
 * Whether dice with `before` ahead of them and `trail` after them, each to the
 * end of their clause, are a heal: "healing" ahead of them ("The healing
 * increases by {@scaledice 1d8|1-9|1d8}"), or "regain(s)" ahead of them with
 * hit points either side ("You regain {@dice 2d4 + 2} hit points"), or
 * "restore(s)" ahead of them with hit points just after it ("restore {@dice
 * 1d6 + 4} hit points"). A wand that "regains {@dice 1d6 + 1} expended
 * charges" is not a heal.
 */
function healsIn(before: string, trail: string): boolean {
  const lead = withoutMixedWords(before);
  if (/\bhealing\b/i.test(lead)) return true;
  const clause = `${lead} ${trail}`;
  if (/\bregains?\b/i.test(lead) && /\bhit points?\b/i.test(clause)) return true;
  const restore = RESTORES_HIT_POINTS.exec(clause);
  return restore !== null && restore.index < lead.length;
}

/**
 * For each token, whether it is a chip its clause calls a heal. A clause runs
 * back and on to a full stop or a tag, through any "Hit Points" tag, so each
 * piece of text is read by the two chips beside it at most: one pass forward
 * and one back, rather than a walk per chip.
 */
export function healingRolls(tokens: readonly EntryToken[]): boolean[] {
  const leads: (string | undefined)[] = [];
  let run = '';
  for (const t of tokens) {
    leads.push(t.kind === 'tag' && READS_HEAL.has(t.tag) ? run : undefined);
    const words = readThrough(t);
    if (words === undefined) run = '';
    else {
      const stop = t.kind === 'text' ? words.lastIndexOf('.') : -1;
      run = stop === -1 ? run + words : words.slice(stop + 1);
    }
  }
  const heals = tokens.map(() => false);
  let trail = '';
  for (let i = tokens.length - 1; i >= 0; i--) {
    const lead = leads[i];
    if (lead !== undefined) heals[i] = healsIn(lead, trail);
    const t = tokens[i] as EntryToken;
    const words = readThrough(t);
    if (words === undefined) trail = '';
    else {
      const stop = t.kind === 'text' ? words.indexOf('.') : -1;
      trail = stop === -1 ? words + trail : words.slice(0, stop);
    }
  }
  return heals;
}
