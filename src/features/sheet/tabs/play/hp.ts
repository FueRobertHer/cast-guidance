import type { RollResult } from '@/dice/types';
import { concentrationDc, type HpLimits, setConcentration } from '@/engine/effectLife';
import type { PlayState } from '@/engine/types';
import { andList } from '@/features/sheet/effectsInPlay';
import { cancelHeld, heldRollStore } from '@/stores/heldRoll';
import type { Notice } from '@/stores/notices';
import { rollLogStore } from '@/stores/rollLog';

/** Drop an orphaned death-save roll prompt once the character is healed above 0 HP. */
export function cancelHeldDeathSave(): void {
  const label = heldRollStore.getState().held?.ask?.label;
  if (label !== undefined && /^death save\b/i.test(label)) cancelHeld();
}

/**
 * How long HP has to stay put before it is said (A11Y-002). A run of taps on
 * the steppers is one change to a listener: only where it ends is spoken.
 */
export const HP_SETTLE_MS = 1000;

/** HP as a screen reader hears it once a change settles; the meter's own words. */
export function hpSpeech(play: Pick<PlayState, 'currentHp' | 'tempHp'>, max: number): string {
  const temp = play.tempHp > 0 ? `, plus ${play.tempHp} temporary` : '';
  return `${play.currentHp} of ${max} hit points${temp}`;
}

/**
 * Damage eats temp HP first; healing caps at max. Dropping to 0 knocks the
 * character out, which the caller settles (`knockedOut`: concentration, Rage)
 * once it knows the drop sticks (Relentless Endurance).
 */
export function applyHp(play: PlayState, delta: number, maxHp: number): void {
  // Any manual HP change means the character is in play now: stop auto-tracking
  // max HP so a deliberate 0-HP / damaged state sticks across level-ups.
  play.hpInitialized = true;
  if (delta < 0) {
    let dmg = -delta;
    const fromTemp = Math.min(play.tempHp, dmg);
    play.tempHp -= fromTemp;
    // Spent, they belong to no effect: ending Heroism later takes nobody's.
    if (play.tempHp === 0) delete play.tempHpFrom;
    dmg -= fromTemp;
    play.currentHp = Math.max(0, play.currentHp - dmg);
  } else {
    play.currentHp = Math.min(maxHp, play.currentHp + delta);
    if (play.currentHp > 0) play.deathSaves = { success: 0, fail: 0 };
  }
}

/**
 * A concentrating character who takes damage must make a CON save
 * (`concentrationDc`: 10 or half the damage, 30 at most in 2024). Rolls it
 * with `rollSave` (the sheet's d20 test, so War Caster and the character's
 * conditions count), logs it, and
 * breaks concentration on a failure. Mutates the draft; returns a notice to
 * show. No-op when not concentrating or already dropped to 0 HP (that breaks
 * it too).
 */
export function rollConcentration(
  play: PlayState,
  damageTaken: number,
  rollSave: (label: string) => RollResult,
  hp: HpLimits,
): Notice | null {
  const label = play.concentratingOn?.label;
  if (label === undefined || damageTaken <= 0 || play.currentHp === 0) return null;
  const dc = concentrationDc(damageTaken, hp.edition);
  const r = rollSave(`Concentration save (DC ${dc})`);
  rollLogStore.getState().append(r);
  const held = r.meta?.autoFail !== true && r.total >= dc;
  const ended = held ? [] : setConcentration(play, undefined, hp).ended;
  const cue = r.meta?.cue === undefined ? '' : ` · ${r.meta.cue}`;
  const gone = ended.length === 0 ? '' : ` · Ended ${andList(ended)}`;
  return {
    title: held ? 'Concentration held' : 'Concentration broken',
    detail: `${label} · rolled ${r.total} vs DC ${dc}${cue}${gone}`,
    tone: held ? 'good' : 'warn',
  };
}
