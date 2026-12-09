/**
 * Which roll chips in tagged rules text are a heal (DS-001), read from the
 * clause around each one. No React here, so a release scan can run it.
 */
import type { EntryToken } from '../tags';
import { tagWords } from './plainText';

/** The tags whose chip is drawn as a heal when its clause says so. */
const READS_HEAL: ReadonlySet<string> = new Set(['dice', 'scaledice']);

/**
 * Every tag drawn as a roll chip. Each ends the clause the chips either side
 * of it read: in "You regain {@dice 1d6} hit points and the target takes
 * {@dice 1d6} necrotic damage", the second die is no heal.
 */
const ROLLS: ReadonlySet<string> = new Set([
  'dice',
  'damage',
  'scaledice',
  'scaledamage',
  'hit',
  'd20',
]);

/**
 * What a tag gives the clause: the 2024 books tag "Hit Points" as a rules
 * term, so that tag reads as its words. Any other tag is a space: a name is
 * not the sentence speaking ("your {@feat Mark of Healing|EFA} feat, you can
 * roll {@dice 1d6}" is no heal).
 */
function wordsOf(t: EntryToken): string {
  if (t.kind === 'text') return t.text;
  const shown = tagWords(t.tag, t.args);
  return shown.length < 20 && /^\s*hit points?\s*$/i.test(shown) ? shown : ' ';
}

/**
 * A spell "that deals damage or restores hit points", whose die then adds to
 * either (Spiritual Focus, Enhanced Bond): its "restores" names the spell, not
 * what the die does, so it is not read. A "regain" after it still is.
 */
const DAMAGE_OR_RESTORES = /\b(damage (?:or|and) )restores?( hit points?)\b/gi;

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
  const lead = before.replace(DAMAGE_OR_RESTORES, '$1$2');
  if (/\bhealing\b/i.test(lead)) return true;
  const clause = `${lead} ${trail}`;
  if (/\bregains?\b/i.test(lead) && /\bhit points?\b/i.test(clause)) return true;
  const restore = RESTORES_HIT_POINTS.exec(clause);
  return restore !== null && restore.index < lead.length;
}

/**
 * For each token, whether it is a chip its clause calls a heal. A clause runs
 * across the tags in it, back and on to a full stop or another roll chip, so
 * each piece of text is read by the two chips beside it at most: one pass
 * forward and one back, rather than a walk per chip.
 */
export function healingRolls(tokens: readonly EntryToken[]): boolean[] {
  const leads: (string | undefined)[] = [];
  let run = '';
  for (const t of tokens) {
    leads.push(t.kind === 'tag' && READS_HEAL.has(t.tag) ? run : undefined);
    if (t.kind === 'tag') run = ROLLS.has(t.tag) ? '' : run + wordsOf(t);
    else {
      const stop = t.text.lastIndexOf('.');
      run = stop === -1 ? run + t.text : t.text.slice(stop + 1);
    }
  }
  const heals = tokens.map(() => false);
  let trail = '';
  for (let i = tokens.length - 1; i >= 0; i--) {
    const lead = leads[i];
    if (lead !== undefined) heals[i] = healsIn(lead, trail);
    const t = tokens[i] as EntryToken;
    if (t.kind === 'tag') trail = ROLLS.has(t.tag) ? '' : wordsOf(t) + trail;
    else {
      const stop = t.text.indexOf('.');
      trail = stop === -1 ? t.text + trail : t.text.slice(0, stop);
    }
  }
  return heals;
}
