import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { RollResult } from '@/dice/types';
import { type HpLimits, knockedOut } from '@/engine/effectLife';
import type { DerivedSheet, PlayState } from '@/engine/types';
import type { HpMode } from '@/features/sheet/HpSheet';
import { isQuickRoll } from '@/lib/quickRoll';
import { withMoments } from '@/play/effectsInPlay';
import { announce } from '@/stores/announcer';
import { characterSessionStore, type DocUpdater } from '@/stores/characterSession';
import { rollFrom, rollHeld } from '@/stores/heldRoll';
import { type Notice, notify } from '@/stores/notices';
import { askConfirm } from '@/ui/dialogs';
import {
  applyHp,
  cancelHeldDeathSave,
  concentrationOwed,
  HP_SETTLE_MS,
  heldConcentrationSave,
  hpSpeech,
  type OwedSave,
  rollConcentration,
  savePassed,
  saveStands,
  settleConcentration,
} from './hp';
import type { InForce } from './inForce';
import type { Payments } from './payments';

/** A concentration save a hit owes, and whose: kept until the HP sheet has gone. */
export interface OwedLater {
  owed: OwedSave;
  charId: string;
}

/** A save a hit owes that is asked a tick after it (`askSoon`), and the timer that asks it. */
export interface OwedSoon {
  later: OwedLater;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * The newest render's character, play state, HP limits and save to ask: a
 * concentration save is asked, and lands, after the render that dealt its hit.
 */
export interface PlayNow {
  charId: string;
  play: PlayState;
  hp: HpLimits;
  ask: InForce['concentrationAsk'];
  /** The newest render's HP mutator, for async callers like a misfire toast tap. */
  hpDelta?: HpActions['hpDelta'];
}

/** What the HP card does: damage, healing and temp HP, and saying where HP ended up. */
export function hpActions({
  sheet,
  play,
  charId,
  update,
  hpKey,
  hpSheetFrom,
  hpNumber,
  setHpSheet,
  hpNow,
  maxHp,
  concentrationAsk,
  rollConcentrationSave,
  usedOf,
  playNow,
  owedAfterSheet,
  owedSoon,
}: {
  sheet: DerivedSheet;
  play: PlayState;
  charId: string;
  update: DocUpdater;
  hpKey: string;
  hpSheetFrom: RefObject<HTMLElement | null>;
  /** The HP total, which a save asked as the HP sheet goes falls back to when its opener has gone. */
  hpNumber: RefObject<HTMLElement | null>;
  setHpSheet: Dispatch<SetStateAction<{ open: boolean; mode: HpMode }>>;
  playNow: RefObject<PlayNow | null>;
  /** The save the HP sheet's hit owes, asked once the sheet has gone (`askAfterHpSheet`). */
  owedAfterSheet: RefObject<OwedLater | null>;
  /** The save a hit owes, asked a tick after it (`askSoon`) unless another hit lands first. */
  owedSoon: RefObject<OwedSoon | null>;
} & Pick<InForce, 'hpNow' | 'maxHp' | 'concentrationAsk' | 'rollConcentrationSave'> &
  Pick<Payments, 'usedOf'>) {
  /** Say where HP ended up, once the taps stop; see {@link HP_SETTLE_MS}. */
  const sayHp = (after: Pick<PlayState, 'currentHp' | 'tempHp'>) =>
    announce(hpSpeech(after, maxHp.value), { key: hpKey, settleMs: HP_SETTLE_MS });

  /**
   * The character's play state as it stands now: the session's, which a step
   * the Play tab has not rendered (a die spent as the roll lands) or another
   * tab (the prompt outlives Play) may have changed; the newest render's where
   * no session holds a character (a test's sheet). None for another character.
   */
  const playOf = (whose: string): PlayState | undefined => {
    const fresh = characterSessionStore.getState().doc;
    if (fresh !== null) return fresh.id === whose ? fresh.play : undefined;
    const now = playNow.current;
    return now?.charId === whose ? now.play : undefined;
  };

  /**
   * A concentration save lands, logged already (`rollFrom` logs it): it breaks
   * or holds concentration, and says which. One that no longer stands (the
   * spell ended since, a drop to 0, another character open) changes nothing
   * and says nothing; its roll stays in the log.
   */
  const landSave =
    ({ owed, charId: whose }: OwedLater) =>
    (r: RollResult) => {
      const now = playOf(whose);
      const hp = playNow.current?.hp ?? hpNow;
      if (now === undefined || !saveStands(now, owed)) return;
      let notice: Notice | null = null;
      // A pass changes nothing, so it writes nothing: only a break is a step in history.
      if (savePassed(r, owed.dc)) notice = settleConcentration(now, owed, r, hp);
      else {
        update((d) => {
          if (d.id === whose) notice = settleConcentration(d.play, owed, r, hp);
        });
      }
      if (notice !== null) notify(notice);
    };

  /**
   * The save waits in the roll prompt, as any d20 test does, from the control
   * that dealt the hit. Cancel lets it go with concentration as it is: the
   * player may roll their own dice and end it by hand. What it offers is the
   * newest render's (`playNow`), not that of the render that dealt the hit.
   */
  const askSave = (later: OwedLater, from: HTMLElement | null) =>
    rollFrom(
      from,
      () => (playNow.current?.ask ?? concentrationAsk)(later.owed.label),
      landSave(later),
    );

  /** The save rolled now, as the sheet sets it, through the same landing. */
  const rollSaveNow = (later: OwedLater) =>
    rollFrom(
      null,
      () => ({ ...concentrationAsk(later.owed.label).roll(), id: crypto.randomUUID() }),
      landSave(later),
    );

  /**
   * The save asked a tick from now, once the page has caught up. Kept in
   * `owedSoon` so a hit landing before then rolls it first, as it would one
   * already in the prompt.
   */
  const askSoon = (later: OwedLater, from: HTMLElement | null) => {
    const timer = setTimeout(() => {
      if (owedSoon.current?.timer !== timer) return;
      owedSoon.current = null;
      askSave(later, from);
    }, 0);
    owedSoon.current = { later, timer };
  };

  /**
   * Each hit owes its own save, in order: one an earlier hit still owes (in
   * the prompt, about to be asked, or not yet asked while the HP sheet goes)
   * is rolled as it stands before the next hit lands. Says whether there was one.
   */
  const settleEarlierSave = (): boolean => {
    const waiting = heldConcentrationSave();
    if (waiting) rollHeld();
    const soon = owedSoon.current;
    owedSoon.current = null;
    if (soon !== null) {
      clearTimeout(soon.timer);
      rollSaveNow(soon.later);
    }
    const later = owedAfterSheet.current;
    owedAfterSheet.current = null;
    if (later !== null) rollSaveNow(later);
    return waiting || soon !== null || later !== null;
  };

  /**
   * Damage or healing from the card (`from`: the button that dealt it) or the
   * HP sheet (`viaSheet`). A hit on a concentrating character asks for the
   * save once it has landed: at once under Quick Roll, inside the hit, as a
   * tap on a d20 control would roll it; otherwise in the roll prompt, opened
   * only once nothing modal covers the page (the Relentless Endurance
   * question, or the HP sheet: `askAfterHpSheet`).
   */
  const hpDelta = async (delta: number, from: HTMLElement | null = null, viaSheet = false) => {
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
    const settledEarlier = settleEarlierSave();
    // Relentless Endurance: when the hit would drop to 0, offer 1 HP instead.
    const dmgToHp = Math.max(0, -delta - play.tempHp);
    const wouldDrop = play.currentHp > 0 && play.currentHp - dmgToHp <= 0;
    const relentless = sheet.resources.find((r) => r.key === 'relentless-endurance');
    const asksRelentless =
      wouldDrop && relentless !== undefined && usedOf('relentless-endurance') < relentless.max;
    const useRelentless =
      asksRelentless &&
      (await askConfirm({
        title: 'Relentless Endurance',
        detail: 'Drop to 1 HP instead of 0? Once per long rest.',
        confirmLabel: 'Stay at 1 HP',
      }));
    const quick = isQuickRoll();
    let notice: Notice | null = null;
    let owed: OwedSave | undefined;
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
      if (quick) notice = rollConcentration(d.play, -delta, rollConcentrationSave, hpNow);
      else owed = concentrationOwed(d.play, -delta, hpNow.edition) ?? undefined;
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
    if (owed === undefined) return;
    const later = { owed, charId };
    if (viaSheet) owedAfterSheet.current = later;
    // The prompt opens once the page has caught up: the question's sheet goes
    // as its answer resolves this, so focus lands on Roll rather than going
    // back behind it; and a save settled just now may have spent a die (a
    // Bardic Inspiration added) the next one must not offer again.
    else if (asksRelentless || settledEarlier) askSoon(later, from);
    else askSave(later, from);
  };
  /** The card's ways into the HP sheet: each opens it on its own mode. */
  const openHpSheet = (mode: HpMode, from: HTMLElement) => {
    hpSheetFrom.current = from;
    setHpSheet({ open: true, mode });
  };
  const applyFromHpSheet = (mode: HpMode, amount: number) => {
    if (mode === 'damage') return hpDelta(-amount, null, true);
    if (mode === 'heal') return hpDelta(amount);
    // Temp HP doesn't stack: the new value replaces the old, and is nobody's effect's.
    update((d) => {
      d.play.tempHp = amount;
      delete d.play.tempHpFrom;
    });
    sayHp({ currentHp: play.currentHp, tempHp: amount });
  };
  /**
   * The HP sheet has gone, and focus is back on what opened it: the save its
   * hit owes opens now, from that control (or the HP total, if it has gone,
   * as the header's HP button goes once the card is back in view). Asked under
   * the sheet, the prompt would sit hidden and out of reach behind it.
   */
  const askAfterHpSheet = () => {
    const later = owedAfterSheet.current;
    owedAfterSheet.current = null;
    if (later === null || later.charId !== charId) return;
    const opener = hpSheetFrom.current;
    askSave(later, opener?.isConnected === true ? opener : hpNumber.current);
  };
  return { hpDelta, openHpSheet, applyFromHpSheet, askAfterHpSheet };
}

/** What hpActions gives the Play tab. */
export type HpActions = ReturnType<typeof hpActions>;
