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

/**
 * The key a character's settling HP line is announced under, so it is only
 * ever about the one it was for.
 */
export const hpAnnouncementKey = (charId: string): string => `hp:${charId}`;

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
 * The CON save a hit owes a concentrating character (`concentrationDc`: 10 or
 * half the damage, 30 at most in 2024): the spell it keeps up, as it stood
 * when the hit landed, and the DC.
 */
export interface OwedSave {
  focus: { label: string; level?: number };
  dc: number;
  /** The roll's label: "Concentration save (DC 12)". */
  label: string;
}

/**
 * The save a hit owes, read off the draft once the hit has landed: none when
 * not concentrating, or when the hit dropped the character to 0 HP (that
 * breaks concentration by itself).
 */
export function concentrationOwed(
  play: PlayState,
  damageTaken: number,
  edition: HpLimits['edition'],
): OwedSave | null {
  const focus = play.concentratingOn;
  if (focus === undefined || damageTaken <= 0 || play.currentHp === 0) return null;
  const dc = concentrationDc(damageTaken, edition);
  return {
    focus: { label: focus.label, ...(focus.level === undefined ? {} : { level: focus.level }) },
    dc,
    label: `Concentration save (DC ${dc})`,
  };
}

/**
 * Whether the save still decides anything as it lands: the character
 * concentrates on the very spell it was owed for, above 0 HP. A spell ended
 * since (by hand, by a drop to 0, by casting another) is not broken again.
 */
export function saveStands(play: PlayState, owed: OwedSave): boolean {
  const focus = play.concentratingOn;
  return (
    play.currentHp > 0 &&
    focus !== undefined &&
    focus.label === owed.focus.label &&
    focus.level === owed.focus.level
  );
}

/** Did the roll make the save? An automatic failure never does. */
export function savePassed(r: RollResult, dc: number): boolean {
  return r.meta?.autoFail !== true && r.total >= dc;
}

/**
 * The save's roll lands: concentration holds, or breaks and ends what it held.
 * Mutates the draft; returns the notice to show, or null when the save no
 * longer stands (`saveStands`), which leaves everything as it is.
 */
export function settleConcentration(
  play: PlayState,
  owed: OwedSave,
  r: RollResult,
  hp: HpLimits,
): Notice | null {
  if (!saveStands(play, owed)) return null;
  const held = savePassed(r, owed.dc);
  const ended = held ? [] : setConcentration(play, undefined, hp).ended;
  const cue = r.meta?.cue === undefined ? '' : ` · ${r.meta.cue}`;
  const gone = ended.length === 0 ? '' : ` · Ended ${andList(ended)}`;
  return {
    title: held ? 'Concentration held' : 'Concentration broken',
    detail: `${owed.focus.label} · rolled ${r.total} vs DC ${owed.dc}${cue}${gone}`,
    tone: held ? 'good' : 'warn',
  };
}

/**
 * The save rolled at once, inside the hit (Quick Roll): with `rollSave` (the
 * sheet's d20 test, so War Caster and the character's conditions count),
 * logged, and settled on the draft. Returns a notice to show, or null when
 * the hit owes no save.
 */
export function rollConcentration(
  play: PlayState,
  damageTaken: number,
  rollSave: (label: string) => RollResult,
  hp: HpLimits,
): Notice | null {
  const owed = concentrationOwed(play, damageTaken, hp.edition);
  if (owed === null) return null;
  const r = rollSave(owed.label);
  rollLogStore.getState().append(r);
  return settleConcentration(play, owed, r, hp);
}

/** Is a concentration save waiting in the roll prompt? */
export function heldConcentrationSave(): boolean {
  const label = heldRollStore.getState().held?.ask?.label;
  return label !== undefined && /^concentration save\b/i.test(label);
}
