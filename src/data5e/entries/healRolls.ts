/**
 * Which roll chips in tagged rules text are a heal (DS-001), read from the
 * sentence around each one. No React here, so a release scan can run it.
 */
import type { EntryToken } from '../tags';
import { tagWords } from './plainText';

/** The tags whose chip is drawn as a heal when its sentence says so. */
const READS_HEAL: ReadonlySet<string> = new Set(['dice', 'scaledice']);

/**
 * How much of its sentence each side of a chip reads. The books need 92
 * characters before one and 21 after it (v2.41.0); a homebrew sentence with no
 * full stop has no end, and every chip reading all of it would be quadratic.
 */
const SIDE_LIMIT = 400;

/**
 * What a tag gives the sentence: the 2024 books tag "Hit Points" as a rules
 * term, so that tag reads as its words. Any other tag is a space: a name is
 * not the sentence speaking ("your {@feat Mark of Healing|EFA} feat, you can
 * roll {@dice 1d6}" is no heal).
 */
function wordsOf(t: EntryToken): string {
  if (t.kind === 'text') return t.text;
  const shown = tagWords(t.tag, t.args);
  return shown.length < 20 && /^\s*hit points?\s*$/i.test(shown) ? shown : ' ';
}

/** Dice that add to damage and healing both, which a heal's colour would misname. */
const DAMAGE_OR_HEALING = /\bdamage (?:or|and) (?:the )?(?:healing|restores?)\b/i;

/**
 * "restore(s)" with "hit point(s)" up to 120 characters on, as the Play tab
 * reads it (`healingWords` in features/sheet/spellRolls.ts): the gap leaves
 * room for the dice and a tag ("restore {@dice 2d6} {@variantrule Hit
 * Points|XPHB}"). The sentence holds no full stop, so the gap is plain.
 */
const RESTORES_HIT_POINTS = /\brestores?\b[^.]{0,120}?\bhit points?\b/i;

/**
 * Whether dice with `lead` before them and `trail` after them, to the ends of
 * their sentence, are a heal: "healing" ahead of them ("The healing increases
 * by {@scaledice 1d8|1-9|1d8}"), or "regain(s)" ahead of them with hit points
 * either side ("You regain {@dice 2d4 + 2} hit points"), or "restore(s)" ahead
 * of them with hit points just after it ("restore {@dice 1d6 + 4} hit
 * points"). A wand that "regains {@dice 1d6 + 1} expended charges" is not a
 * heal, nor is a die a spell "that deals damage or restores hit points" adds
 * to either.
 */
function healsIn(lead: string, trail: string): boolean {
  if (DAMAGE_OR_HEALING.test(lead)) return false;
  if (/\bhealing\b/i.test(lead)) return true;
  const sentence = `${lead} ${trail}`;
  if (/\bregains?\b/i.test(lead) && /\bhit points?\b/i.test(sentence)) return true;
  const restore = RESTORES_HIT_POINTS.exec(sentence);
  return restore !== null && restore.index < lead.length;
}

/**
 * For each token, whether it is a chip its sentence calls a heal. A sentence
 * runs across the tags in it to the full stops either side, read to
 * `SIDE_LIMIT` characters each way, in one pass forward and one back rather
 * than a walk per chip.
 */
export function healingRolls(tokens: readonly EntryToken[]): boolean[] {
  const leads: (string | undefined)[] = [];
  let run = '';
  for (const t of tokens) {
    leads.push(t.kind === 'tag' && READS_HEAL.has(t.tag) ? run : undefined);
    if (t.kind === 'tag') run += wordsOf(t);
    else {
      const stop = t.text.lastIndexOf('.');
      run = stop === -1 ? run + t.text : t.text.slice(stop + 1);
    }
    if (run.length > SIDE_LIMIT) run = run.slice(-SIDE_LIMIT);
  }
  const heals = tokens.map(() => false);
  let trail = '';
  for (let i = tokens.length - 1; i >= 0; i--) {
    const lead = leads[i];
    if (lead !== undefined) heals[i] = healsIn(lead, trail);
    const t = tokens[i] as EntryToken;
    if (t.kind === 'tag') trail = wordsOf(t) + trail;
    else {
      const stop = t.text.indexOf('.');
      trail = stop === -1 ? t.text + trail : t.text.slice(0, stop);
    }
    if (trail.length > SIDE_LIMIT) trail = trail.slice(0, SIDE_LIMIT);
  }
  return heals;
}
