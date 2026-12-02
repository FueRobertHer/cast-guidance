import type {
  ActionCost,
  ActionEconomy,
  CharacterDoc,
  DerivedSheet,
  PlayState,
  SlotPrice,
} from '@/engine/types';
import {
  type ActionRestore,
  type ActionSpend,
  type ActionUse,
  applyRestore,
} from '@/features/sheet/actionUse';
import { type SlotSpent, spendSlot } from '@/features/sheet/castResources';
import { rollHitDie } from '@/features/sheet/hitDieHeal';
import { giveBack } from '@/features/sheet/rest';
import {
  hitDiceLeft,
  hitDiePlan,
  slotLeft,
  slotPlan,
  slotsLeftFor,
} from '@/features/sheet/slotCost';
import type { DocUpdater } from '@/stores/characterSession';
import { attackInPlay, castFrom, type HeldCast } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { applyHp, cancelHeldDeathSave } from './hp';
import type { InForce } from './inForce';

/** What Use spends and buys back: the uses, the turn, a slot or a Hit Point Die. */
export function payments({
  sheet,
  doc,
  play,
  update,
  maxHp,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  play: PlayState;
  update: DocUpdater;
} & Pick<InForce, 'maxHp'>) {
  /**
   * Trigger an action: mark its slice of the turn used (a rider has none) AND
   * spend what it costs, in a single update so the sheet stays honest.
   */
  const triggerAction = (
    economy: ActionEconomy,
    spends: readonly ActionSpend[],
    label?: string,
    regains?: ActionUse['regains'],
    then?: (d: CharacterDoc) => void,
  ) =>
    update(
      (d) => {
        const entryOf = (key: string) => d.play.resources.find((r) => r.key === key);
        // All of it or none: a tap that beat the last render must not take half a cost,
        // or the use of something with nothing left to refill.
        if (spends.some((s) => (entryOf(s.key)?.used ?? 0) + s.amount > s.max)) return;
        const refilled = regains !== undefined ? entryOf(regains.key) : undefined;
        if (regains !== undefined && (refilled === undefined || refilled.used <= 0)) return;
        if (economy !== 'none') {
          const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
          turn[economy] = true;
          d.play.turn = turn;
        }
        for (const { key, amount } of spends) {
          const entry = entryOf(key);
          if (entry !== undefined) entry.used += amount;
          else d.play.resources.push({ key, used: amount });
        }
        if (regains !== undefined && refilled !== undefined) {
          giveBack(refilled, regains.max, regains.amount);
        }
        then?.(d);
      },
      label !== undefined ? `Used ${label}` : undefined,
    );
  /** Buy a use back. It takes nothing from the turn: "no action required". */
  const restoreUse = (restore: ActionRestore) =>
    update((d) => void applyRestore(d.play.resources, restore), `Restored ${restore.label}`);
  /** What is left to pay a spell slot or Hit Point Die price with. */
  const paying = {
    slotsLeft: (price: SlotPrice) => slotsLeftFor(sheet, play, price),
    hitDiceLeft: hitDiceLeft(sheet, play).reduce((n, s) => n + s.left, 0),
  };
  /** A slot as the history names it. */
  const slotWords = (r: SlotSpent) =>
    r.kind === 'pact' ? 'a pact slot' : `a level ${String(r.level)} slot`;
  /**
   * Spend what Use takes beside a slot or a die, in the update that spends that:
   * the slice of the turn and the uses. False, spending nothing, when a use is gone.
   */
  const spendUses = (d: CharacterDoc, economy: ActionEconomy, spends: readonly ActionSpend[]) => {
    const entryOf = (key: string) => d.play.resources.find((r) => r.key === key);
    if (spends.some((x) => (entryOf(x.key)?.used ?? 0) + x.amount > x.max)) return false;
    if (economy !== 'none') {
      const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
      turn[economy] = true;
      d.play.turn = turn;
    }
    for (const { key, amount } of spends) {
      const entry = entryOf(key);
      if (entry !== undefined) entry.used += amount;
      else d.play.resources.push({ key, used: amount });
    }
    return true;
  };
  /**
   * Use paid with a spell slot (Divine Smite, Song of Defense): the prompt offers
   * the slots that pay as tiles, and rolls what the level picked buys. Paying
   * marks the turn, spends the uses and the slot, and refills the pool a slot
   * turns into (Font of Magic), all in one update or none of it.
   */
  const payWithSlot = (
    from: HTMLElement | null,
    label: string,
    economy: ActionEconomy,
    spends: readonly ActionSpend[],
    cost: ActionCost,
    rowKey: string,
  ) => castFrom(from, slotUse(label, economy, spends, cost, rowKey));
  /** What paying with a slot offers and does, as tiles: for its own prompt, or a hit's damage. */
  const slotUse = (
    label: string,
    economy: ActionEconomy,
    spends: readonly ActionSpend[],
    cost: ActionCost,
    rowKey: string,
  ): HeldCast =>
    slotPlan({
      id: `${doc.id}|slot|${rowKey}`,
      title: label,
      verb: 'Use',
      sheet,
      play,
      price: cost,
      dice: cost.slotDice,
      crit: () => {
        const attack = attackInPlay();
        return attack?.crit === true && attack.by === doc.id;
      },
      pay: (r) =>
        update(
          (d) => {
            // A slot turned into points needs points spent to come back (Font of Magic),
            // checked here too: the pool may have refilled behind the waiting prompt.
            const refill = sheet.resources.find((x) => x.key === cost.slotRefills);
            const entry = d.play.resources.find((x) => x.key === refill?.key);
            if (cost.slotRefills !== undefined && (entry === undefined || entry.used <= 0)) return;
            if (!slotLeft(sheet, d.play, r) || !spendUses(d, economy, spends)) return;
            spendSlot(d.play, r);
            if (refill !== undefined && entry !== undefined) giveBack(entry, refill.max, r.level);
          },
          `Used ${label} with ${slotWords(r)}`,
        ),
    });
  /**
   * Use paid with a Hit Point Die, which heals as the HP card's chip does: at once
   * with one size of die, else the prompt offers a tile a size.
   */
  const payWithHitDie = (
    from: HTMLElement | null,
    label: string,
    economy: ActionEconomy,
    spends: readonly ActionSpend[],
    cost: ActionCost,
    rowKey: string,
  ) => {
    const heals = cost.hitDieHeals ?? 'roll';
    const conMod = sheet.abilities.con.mod;
    // Under the character's Hit Point Die rules, as an action's die: not a short rest's.
    const rollDie = (die: string, as: string) =>
      rollHitDie(die, sheet.hitDieRules, {
        plusCon: heals === 'rollPlusCon',
        conMod,
        shortRest: false,
        ...(cost.hitDieAtLeast === undefined
          ? {}
          : { atLeast: { at: cost.hitDieAtLeast, source: label } }),
        label: as,
      });
    const spendDie = (die: string, rolled?: number) => {
      let healedTo = play.currentHp;
      update((d) => {
        const spent = d.play.hitDiceSpent[die] ?? 0;
        if (spent >= (sheet.hitDice[die] ?? 0) || !spendUses(d, economy, spends)) return;
        d.play.hitDiceSpent[die] = spent + 1;
        let total = rolled;
        if (total === undefined) {
          const r = rollDie(die, `${label} (${die})`);
          rollLogStore.getState().append(r);
          total = r.total;
        }
        applyHp(d.play, Math.max(0, total), maxHp.value);
        healedTo = d.play.currentHp;
      }, `Used ${label} (${die})`);
      if (healedTo > 0) cancelHeldDeathSave();
    };
    const sizes = hitDiceLeft(sheet, play).filter((x) => x.left > 0);
    const only = sizes.length === 1 ? sizes[0] : undefined;
    if (only !== undefined) {
      spendDie(only.die);
      return;
    }
    // The roll lands before the die is paid: the heal waits for the payment's update.
    let rolled: number | undefined;
    castFrom(
      from,
      hitDiePlan({
        id: `${doc.id}|hit-die|${rowKey}`,
        title: label,
        sheet,
        play,
        heals,
        conMod,
        pay: (die) => spendDie(die, rolled),
        roll: (die) => rollDie(die, label),
      }),
      (r) => {
        rolled = r.total;
      },
    );
  };
  /** Buy a use back with a spell slot, picked in the prompt. */
  const restoreWithSlot = (from: HTMLElement | null, restore: ActionRestore, rowKey: string) =>
    castFrom(
      from,
      slotPlan({
        id: `${doc.id}|restore|${rowKey}`,
        title: restore.label,
        verb: 'Restore',
        sheet,
        play,
        price: restore.slot ?? {},
        pay: (r) =>
          update(
            (d) => {
              if (!slotLeft(sheet, d.play, r) || !applyRestore(d.play.resources, restore)) return;
              spendSlot(d.play, r);
            },
            `Restored ${restore.label} with ${slotWords(r)}`,
          ),
      }),
    );
  const usedOf = (key: string) => play.resources.find((r) => r.key === key)?.used ?? 0;
  const setUsed = (key: string, used: number) =>
    update((d) => {
      const entry = d.play.resources.find((r) => r.key === key);
      if (entry !== undefined) entry.used = used;
      else d.play.resources.push({ key, used });
    });
  return {
    triggerAction,
    restoreUse,
    paying,
    payWithSlot,
    slotUse,
    payWithHitDie,
    restoreWithSlot,
    usedOf,
    setUsed,
  };
}

/** What payments gives the Play tab. */
export type Payments = ReturnType<typeof payments>;
