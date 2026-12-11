import { type HpLimits, newTurn } from '@/engine/effectLife';
import type { CharacterDoc, OverridePath } from '@/engine/types';
import { momentLines, newTurnLines, withMoments } from '@/features/sheet/effectsInPlay';
import type { Notice } from '@/stores/notices';

/**
 * What the Play cards change on the character, as named edits of a draft.
 * Each takes the draft `update` hands it and does one thing, so the card says
 * what it does and the rule can be tested without a card. A recipe that is a
 * single call to a domain function (`applyEffect`, `payOffer`,
 * `setConcentration`) stays in its card.
 */

/** Set a manual override of a derived value, or clear it with `null`. */
export function setOverride(draft: CharacterDoc, key: OverridePath, value: number | null): void {
  if (value === null) delete draft.overrides[key];
  else draft.overrides[key] = { value };
}

/** Inspiration, had or not. */
export function toggleInspiration(draft: CharacterDoc): void {
  draft.play.inspiration = !draft.play.inspiration;
}

/**
 * A death save's roll: a natural 20 stands the character up on 1 HP with the
 * saves cleared, a natural 1 is two failures, 10 or more a success and
 * anything lower a failure. Each tally stops at 3.
 */
export function applyDeathSave(draft: CharacterDoc, natural: number | undefined, total: number) {
  const saves = draft.play.deathSaves;
  if (natural === 20) {
    draft.play.currentHp = 1;
    draft.play.deathSaves = { success: 0, fail: 0 };
  } else if (natural === 1) {
    saves.fail = Math.min(3, saves.fail + 2);
  } else if (total >= 10) {
    saves.success = Math.min(3, saves.success + 1);
  } else {
    saves.fail = Math.min(3, saves.fail + 1);
  }
}

/** A tap on pip `n` (1 to 3) of the successes or failures: fills up to it, or lowers to just under it. */
export function tapDeathSavePip(draft: CharacterDoc, kind: 'success' | 'fail', n: number): void {
  draft.play.deathSaves[kind] = draft.play.deathSaves[kind] >= n ? n - 1 : n;
}

/** Action, bonus action or reaction, used or not. */
export function toggleTurnSlot(draft: CharacterDoc, slot: 'action' | 'bonus' | 'reaction'): void {
  const turn = draft.play.turn ?? { action: false, bonus: false, reaction: false };
  turn[slot] = !turn[slot];
  draft.play.turn = turn;
}

/**
 * One of the extra boxes an effect adds (Haste's action): marked used when it
 * was `wasUsed` not, and cleared when it was.
 */
export function toggleExtraUse(draft: CharacterDoc, label: string, wasUsed: boolean): void {
  const turn = draft.play.turn ?? { action: false, bonus: false, reaction: false };
  const extra = (turn.extra ?? []).filter((e) => e !== label);
  if (!wasUsed) extra.push(label);
  if (extra.length > 0) turn.extra = extra;
  else delete turn.extra;
  draft.play.turn = turn;
}

/**
 * New turn: the action economy is ready again and what starts or ends with
 * the turn is applied. Returns the notice to say it in, or null when there is
 * nothing to say.
 */
export function startNewTurn(draft: CharacterDoc, hpNow: HpLimits): Notice | null {
  const extraBack = draft.play.turn?.extra ?? [];
  draft.play.turn = { action: false, bonus: false, reaction: false };
  // A start-of-turn moment's lines join the rest, with its tone
  // (a warning warns) and where it came from.
  const { moments, ...turn } = newTurn(draft.play, hpNow);
  const lines = newTurnLines(turn, extraBack, draft.play.tempHp);
  if (lines.length > 0 || (moments !== undefined && momentLines(moments).length > 0))
    return withMoments({ title: 'New turn', detail: lines.join(' · '), tone: 'info' }, moments);
  return null;
}

/** The d20s a long rest foretold for a pool (Portent), replacing the last ones. */
export function setForetold(draft: CharacterDoc, key: string, numbers: number[]): void {
  draft.play.foretold = { ...draft.play.foretold, [key]: numbers };
}
