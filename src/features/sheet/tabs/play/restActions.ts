import type { RollResult } from '@/dice/types';
import { conditionMaxHp } from '@/engine/conditions';
import { idleChargePools } from '@/engine/curated/itemCharges';
import { endEffects } from '@/engine/effectLife';
import type { RestDone } from '@/engine/rest';
import type { CharacterDoc, DerivedSheet } from '@/engine/types';
import { rollHitDie, rollRestExtras } from '@/features/sheet/hitDieHeal';
import {
  NO_SHORT_PICKS,
  type RecoveryPicks,
  type ShortRestPicks,
} from '@/features/sheet/RestSheet';
import { recoverSlots, restWith, spendHitDie } from '@/features/sheet/rest';
import { hitDieRoll } from '@/features/sheet/slotCost';
import type { useSpellData } from '@/features/sheet/spellData';
import { andList, conditionsInForce, withMoments } from '@/play/effectsInPlay';
import { clearCharVolleys } from '@/stores/attackVolley';
import type { DocUpdater } from '@/stores/characterSession';
import { castFrom } from '@/stores/heldRoll';
import { type Notice, notify } from '@/stores/notices';
import { rollLogStore } from '@/stores/rollLog';
import { applyHp, cancelHeldDeathSave } from './hp';
import type { InForce } from './inForce';

/** The rests, and a Hit Point Die spent to heal. */
export function restActions({
  sheet,
  doc,
  update,
  entities,
  conditionEntry,
  hpNow,
  maxHp,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  update: DocUpdater;
  entities: ReturnType<typeof useSpellData>['entities'];
  conditionEntry: (name: string) => unknown;
} & Pick<InForce, 'hpNow' | 'maxHp'>) {
  /**
   * Take a rest, ending the effects ticked first, so Aid's +5 does not outlive
   * it, then the rest's moments (H9), once its recovery is done.
   */
  const finishRest = (
    rest: 'short' | 'long',
    ends: ReadonlySet<string>,
    recover: RecoveryPicks = new Map(),
    picks: ShortRestPicks = NO_SHORT_PICKS,
  ) => {
    let done: RestDone | undefined;
    let full = true;
    let currentAfterRest = doc.play.currentHp;
    const recovered: string[] = [];
    const healed: string[] = [];
    update(
      (d) => {
        done = restWith(d.play, sheet, rest, doc.rulesVersion, {
          before: endEffects(d.play, ends, hpNow),
          idle: idleChargePools(d, sheet.resources, entities),
          conditionEntry,
        });
        // Slots picked back as the short rest ends (Arcane Recovery), each pool's use spent.
        if (rest === 'short') {
          for (const [key, picks] of recover) {
            const said = recoverSlots(d.play, sheet, key, picks);
            if (said !== undefined) recovered.push(said);
          }
        }
        if (rest === 'short') {
          // The Hit Dice picked, spent and rolled as the rest ends, then what
          // heals once more (Song of Rest). Each is said as
          // what it healed, which the maximum may hold below the roll.
          // The maximum the HP card heals up to, as the rest leaves it: what
          // the effects it ended took off, then 2014 Exhaustion's halving.
          const max = conditionMaxHp(
            hpNow.maxHp + done.change.maxHpChange,
            conditionsInForce(d.play.conditions, sheet.conditionImmunities),
            doc.rulesVersion,
            { immune: sheet.conditionImmunities },
          ).value;
          const heal = (rolls: readonly RollResult[], said: string) => {
            if (rolls.length === 0) return;
            const was = d.play.currentHp;
            let rolled = 0;
            for (const r of rolls) {
              rollLogStore.getState().append(r);
              rolled += Math.max(0, r.total);
              applyHp(d.play, Math.max(0, r.total), max);
            }
            const gained = d.play.currentHp - was;
            healed.push(
              `${said} healed ${String(gained)}${gained < rolled ? ` of ${String(rolled)}` : ''}`,
            );
          };
          const dice = Object.entries(picks.hitDice).flatMap(([die, n]) =>
            Array.from({ length: n }, () =>
              spendHitDie(d.play, sheet.hitDice, die, sheet.abilities.con.mod, {
                rules: sheet.hitDieRules,
              }),
            ).filter((r) => r !== undefined),
          );
          heal(dice, dice.length === 1 ? 'Hit Die' : 'Hit Dice');
          // A die picked that was gone by now (spent in another tab) is said, not lost unseen.
          const picked = Object.values(picks.hitDice).reduce((sum, n) => sum + n, 0);
          if (dice.length < picked) {
            const gone = picked - dice.length;
            healed.push(
              `${String(gone)} Hit ${gone === 1 ? 'Die was' : 'Dice were'} already spent`,
            );
          }
          // Each one checked heals: by the rules only with a die spent, which
          // the sheet says, but the tick is the player's table's call.
          for (const r of rollRestExtras(picks.extras)) heal([r], r.label ?? r.expr);
        }
        currentAfterRest = d.play.currentHp;
        // A table that heals less on a long rest can leave it short of full.
        full = d.play.currentHp >= hpNow.maxHp + done.change.maxHpChange;
      },
      rest === 'short' ? 'Short rest' : 'Long rest',
    );
    // A rest ends any rays or strikes still to roll.
    clearCharVolleys(doc.id);
    if (currentAfterRest > 0) cancelHeldDeathSave();
    const restored = done?.restored ?? [];
    const ended = done?.change.ended ?? [];
    const said = [
      ...healed,
      ...(restored.length > 0 ? [`Restored ${restored.join(', ')}`] : []),
      ...recovered,
      ...(ended.length > 0 ? [`Ended ${andList(ended)}`] : []),
    ];
    const notice: Notice =
      rest === 'short'
        ? {
            title: 'Short rest',
            detail: said.length > 0 ? said.join(' · ') : 'Nothing to restore',
            tone: said.length > 0 ? 'good' : 'info',
          }
        : {
            title: 'Long rest complete',
            detail:
              said.length > 0 ? said.join(' · ') : full ? 'Already at full' : 'Nothing to restore',
            tone: 'good',
          };
    notify(withMoments(notice, done?.change.moments) ?? notice);
  };
  /**
   * Spend one hit die of a size to heal, from the HP card's chip: opens the
   * roll prompt first so the player confirms or cancels before a die is spent.
   */
  const healWithHitDie = (die: string, from: HTMLElement | null = null) => {
    const total = sheet.hitDice[die] ?? 0;
    const left = Math.max(0, total - (doc.play.hitDiceSpent[die] ?? 0));
    if (left <= 0) return;
    const conMod = sheet.abilities.con.mod;
    const expr = hitDieRoll(die, 'rollPlusCon', conMod);
    let rolled: number | undefined;
    castFrom(
      from,
      {
        id: `${doc.id}|hp-hit-die|${die}`,
        spell: `${die} Hit Die`,
        verb: 'Use',
        groups: [],
        picked: die,
        note: () => `Spends 1 of ${String(left)} ${die} Hit Dice and heals you.`,
        line: () => expr,
        dice: () => ({
          expr,
          label: `Hit die (${die})`,
          kind: 'heal',
          make: () =>
            rollHitDie(die, sheet.hitDieRules, {
              plusCon: true,
              conMod,
              shortRest: true,
              label: `Hit die (${die})`,
            }),
        }),
        cast: () => {
          if (rolled === undefined) return;
          let healedTo = doc.play.currentHp;
          update((d) => {
            const spent = d.play.hitDiceSpent[die] ?? 0;
            if (spent >= total) return;
            d.play.hitDiceSpent[die] = spent + 1;
            applyHp(d.play, Math.max(0, rolled ?? 0), maxHp.value);
            healedTo = d.play.currentHp;
          });
          if (healedTo > 0) cancelHeldDeathSave();
        },
      },
      (r) => {
        rolled = r.total;
      },
      { face: { text: expr, tone: 'heal' } },
    );
  };
  return { finishRest, healWithHitDie };
}

/** What restActions gives the Play tab. */
export type RestActions = ReturnType<typeof restActions>;
