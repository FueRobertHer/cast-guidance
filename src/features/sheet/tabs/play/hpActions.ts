import type { Dispatch, RefObject, SetStateAction } from 'react';
import { knockedOut } from '@/engine/effectLife';
import type { DerivedSheet, PlayState } from '@/engine/types';
import { withMoments } from '@/features/sheet/effectsInPlay';
import type { HpMode } from '@/features/sheet/HpSheet';
import { announce } from '@/stores/announcer';
import type { DocUpdater } from '@/stores/characterSession';
import { type Notice, notify } from '@/stores/notices';
import { askConfirm } from '@/ui/dialogs';
import { applyHp, cancelHeldDeathSave, HP_SETTLE_MS, hpSpeech, rollConcentration } from './hp';
import type { InForce } from './inForce';
import type { Payments } from './payments';

/** What the HP card does: damage, healing and temp HP, and saying where HP ended up. */
export function hpActions({
  sheet,
  play,
  update,
  hpKey,
  hpSheetFrom,
  setHpSheet,
  hpNow,
  maxHp,
  rollConcentrationSave,
  usedOf,
}: {
  sheet: DerivedSheet;
  play: PlayState;
  update: DocUpdater;
  hpKey: string;
  hpSheetFrom: RefObject<HTMLElement | null>;
  setHpSheet: Dispatch<SetStateAction<{ open: boolean; mode: HpMode }>>;
} & Pick<InForce, 'hpNow' | 'maxHp' | 'rollConcentrationSave'> &
  Pick<Payments, 'usedOf'>) {
  /** Say where HP ended up, once the taps stop; see {@link HP_SETTLE_MS}. */
  const sayHp = (after: Pick<PlayState, 'currentHp' | 'tempHp'>) =>
    announce(hpSpeech(after, maxHp.value), { key: hpKey, settleMs: HP_SETTLE_MS });
  const hpDelta = async (delta: number) => {
    const after = { currentHp: play.currentHp, tempHp: play.tempHp };
    // Healing is a plain apply; damage may force a concentration save.
    if (delta >= 0) {
      update((d) => {
        applyHp(d.play, delta, maxHp.value);
        after.currentHp = d.play.currentHp;
        after.tempHp = d.play.tempHp;
      });
      if (after.currentHp > 0) cancelHeldDeathSave();
      sayHp(after);
      return;
    }
    // Relentless Endurance: when the hit would drop to 0, offer 1 HP instead.
    const dmgToHp = Math.max(0, -delta - play.tempHp);
    const wouldDrop = play.currentHp > 0 && play.currentHp - dmgToHp <= 0;
    const relentless = sheet.resources.find((r) => r.key === 'relentless-endurance');
    const useRelentless =
      wouldDrop &&
      relentless !== undefined &&
      usedOf('relentless-endurance') < relentless.max &&
      (await askConfirm({
        title: 'Relentless Endurance',
        detail: 'Drop to 1 HP instead of 0? Once per long rest.',
        confirmLabel: 'Stay at 1 HP',
      }));
    let notice: Notice | null = null;
    let out: ReturnType<typeof knockedOut> | undefined;
    update((d) => {
      applyHp(d.play, delta, maxHp.value);
      if (useRelentless && d.play.currentHp === 0) {
        d.play.currentHp = 1; // never actually hit 0, so concentration holds
        const entry = d.play.resources.find((r) => r.key === 'relentless-endurance');
        if (entry !== undefined) entry.used += 1;
        else d.play.resources.push({ key: 'relentless-endurance', used: 1 });
      }
      // Dropping to 0 knocks the character out: concentration and what it
      // held end, and Rage with them.
      if (d.play.currentHp === 0) out = knockedOut(d.play, hpNow);
      notice = rollConcentration(d.play, -delta, rollConcentrationSave, hpNow);
      after.currentHp = d.play.currentHp;
      after.tempHp = d.play.tempHp;
    });
    sayHp(after);
    // What dropping to 0 set off (a moment's cue, an effect it ended), with the
    // concentration save's notice when there is one: the toast shows one at a time.
    const said = withMoments(notice, out?.moments);
    if (said !== null) notify(said);
    else if (useRelentless) {
      notify({
        title: 'Relentless Endurance',
        detail: 'Dropped to 1 HP instead of 0, used for the day',
        tone: 'good',
      });
    }
  };
  /** The card's ways into the HP sheet: each opens it on its own mode. */
  const openHpSheet = (mode: HpMode, from: HTMLElement) => {
    hpSheetFrom.current = from;
    setHpSheet({ open: true, mode });
  };
  const applyFromHpSheet = (mode: HpMode, amount: number) => {
    if (mode === 'damage') return hpDelta(-amount);
    if (mode === 'heal') return hpDelta(amount);
    // Temp HP doesn't stack: the new value replaces the old, and is nobody's effect's.
    update((d) => {
      d.play.tempHp = amount;
      delete d.play.tempHpFrom;
    });
    sayHp({ currentHp: play.currentHp, tempHp: amount });
  };
  return { hpDelta, openHpSheet, applyFromHpSheet };
}

/** What hpActions gives the Play tab. */
export type HpActions = ReturnType<typeof hpActions>;
