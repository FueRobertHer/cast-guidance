import { AlertTriangle } from 'lucide-react';
import { type RefObject, useState } from 'react';
import { useStore } from 'zustand';
import { applyEffect, endEffect, setConcentration } from '@/engine/effectLife';
import type { ActionEconomy } from '@/engine/types';
import { actionUse } from '@/features/sheet/actionUse';
import { entriesText, oncePerTurn } from '@/features/sheet/damageAdds';
import { answersTo, namedStart } from '@/features/sheet/namedStarts';
import { plural } from '@/lib/describeRemoval';
import { randomId } from '@/lib/randomId';
import { capabilityKey } from '@/play/combatCapabilities';
import { attackVolleyStore, endVolley } from '@/stores/attackVolley';
import { characterSessionStore } from '@/stores/characterSession';
import { attackInPlay, cancelHeld, ownForThisRoll } from '@/stores/heldRoll';
import { notify } from '@/stores/notices';
import { Button } from '@/ui/Button';
import { askChoice } from '@/ui/dialogs';
import { ECONOMY_ORDER, EconomyIcon, EconomyMark } from '@/ui/EconomyIcon';
import { FeatureInfoSheet, findFeatureInfo } from '@/ui/FeatureInfoSheet';
import { FilterToggles } from '@/ui/FilterToggles';
import { Tip, type useTip } from '@/ui/Hint';
import { RollChip } from '@/ui/RollChip';
import { openListClass } from '@/ui/surfaces';
import { PlaySection } from './PlaySection';
import { ROW, ROW_ACTIONS, RULES } from './styles';
import { usePlay } from './usePlay';

/** Past this many actions, the card can narrow to what a turn has left. */
export const ACTIONS_BEFORE_FILTER = 4;

/** The casting-time chips' words (DS-001 FilterChips), short beside their marks. */
const CHIP_WORDS: Record<ActionEconomy, string> = {
  action: 'Action',
  bonus: 'Bonus',
  reaction: 'Reaction',
  none: 'Free',
};

/** The actions, each with its Use, its roll, and what it spends. */
export function ActionsCard({
  hpTip,
  rulesTip,
  startedAt,
}: {
  hpTip: ReturnType<typeof useTip>;
  rulesTip: ReturnType<typeof useTip>;
  startedAt: RefObject<Map<string, number>>;
}) {
  const {
    sheet,
    doc,
    update,
    force: { hpNow, inPlay, limits },
    rolls: { attackDamage },
    pay: { triggerAction, restoreUse, paying, payWithSlot, payWithHitDie, restoreWithSlot, usedOf },
    turn: { markSurge, opportunityInPlay, markOnce, flurryAttack, riderDamage },
  } = usePlay();
  const play = doc.play;
  // Flurry of Blows' strikes still to make, by row.
  const volleys = useStore(attackVolleyStore, (s) => s.volleys);
  // Past four actions, chips narrow the card to what the turn has left, one
  // chip for each economy some action takes. Only what is offered counts, so
  // a chip that goes with its last action can never hide the list unseen.
  const [picked, setPicked] = useState<ActionEconomy[]>([]);
  const present = ECONOMY_ORDER.filter((e) => sheet.actions.some((a) => a.economy === e));
  const filterable = sheet.actions.length > ACTIONS_BEFORE_FILTER && present.length > 1;
  const on = filterable ? picked.filter((e) => present.includes(e)) : [];
  // A chip that goes takes its choice with it, so the filter does not come
  // back on by itself when those actions return.
  if (on.length !== picked.length) setPicked(on);
  const shown =
    on.length === 0 ? sheet.actions : sheet.actions.filter((a) => on.includes(a.economy));
  return (
    <PlaySection
      charId={doc.id}
      id="actions"
      title="Actions"
      summary={plural(sheet.actions.length, 'action')}
    >
      {/* One tip at a time: this one waits for the HP card's to go. */}
      {rulesTip.shown && !hpTip.shown && (
        <Tip onDismiss={rulesTip.dismiss}>Tap a name for its rules.</Tip>
      )}
      {filterable && (
        <FilterToggles
          label="Casting time"
          options={present.map((e) => ({
            value: e,
            label: CHIP_WORDS[e],
            icon: <EconomyIcon economy={e} />,
          }))}
          value={on}
          onChange={setPicked}
        />
      )}
      {/* One list, a row per action, as Attacks and Resources are: what it is on
          the left, and its Use or its roll at the end, in one column down the
          card, dropping under the name where both do not fit. */}
      <div className={`@container ${openListClass}`}>
        {shown.map((a) => {
          const info = findFeatureInfo(sheet.features, a.label, a.origin);
          // Damage added to a hit once a turn (Sneak Attack): rolled here,
          // it is marked used for the turn, as the damage prompt marks it.
          const once = a.roll !== undefined && oncePerTurn(entriesText(info?.entries));
          // Action Surge: one more action, so one more Attack action's attacks.
          const surges = capabilityKey(a.label) === 'action surge';
          // What it spends: a use of the pool sharing its name, and the pool
          // its cost names. See `actionUse`.
          const use = actionUse(a, sheet.resources, usedOf, paying);
          // What its Use puts in play (Rage, Innate Sorcery), and that
          // effect while it lasts, when the Use button becomes End.
          const starts = namedStart(a, doc);
          const started =
            starts === undefined
              ? undefined
              : inPlay.find((e) => e.mine === true && answersTo(e, starts.name));
          const rowKey = `${a.origin}:${a.label}:${a.economy}`;
          const recent = () => Date.now() - (startedAt.current.get(rowKey) ?? 0) < 1000;
          const stamp = () => startedAt.current.set(rowKey, Date.now());
          // Using it marks the right slice of the turn and spends the pips,
          // and puts in play what it starts, in the same update.
          // Flurry of Blows with an Unarmed Strike to make it: Use opens the
          // first strike, which pays as it lands, and the strikes follow it.
          const flurry =
            flurryAttack !== undefined &&
            capabilityKey(a.label) === 'flurry of blows' &&
            use.slot === undefined &&
            use.hitDie === undefined
              ? flurryAttack
              : undefined;
          const strikes = flurry === undefined ? undefined : volleys[flurry.key(rowKey)];
          /** Pays for the Flurry as its first strike lands: false when it cannot now. */
          const payFlurry = () => {
            const fresh = characterSessionStore.getState().doc;
            const resources = (fresh?.id === doc.id ? fresh : doc).play.resources;
            const fits = use.spends.every(
              (x) => (resources.find((r) => r.key === x.key)?.used ?? 0) + x.amount <= x.max,
            );
            if (!fits) {
              notify({
                title: 'No uses left',
                detail: `${a.label} could not be paid, so nothing was spent.`,
                tone: 'warn',
              });
              return false;
            }
            triggerAction(a.economy, use.spends, a.label);
            return true;
          };
          const trigger = async (from: HTMLElement | null = null) => {
            if (flurry !== undefined) {
              const spends = use.title.replace(/^Use: /, '');
              const note = `${spends.charAt(0).toUpperCase()}${spends.slice(1)}, hit or miss.`;
              flurry.open(from, rowKey, note, payFlurry);
              return;
            }
            if (use.slot !== undefined) {
              payWithSlot(from, a.label, a.economy, use.spends, use.slot, rowKey);
              return;
            }
            if (use.hitDie !== undefined) {
              payWithHitDie(from, a.label, a.economy, use.spends, use.hitDie, rowKey);
              return;
            }
            if (starts === undefined) {
              triggerAction(a.economy, use.spends, a.label, use.regains, (d) => {
                if (once) markOnce(d, rowKey, opportunityInPlay());
                if (surges) markSurge(d);
              });
              return;
            }
            if (recent()) return;
            const focus = play.concentratingOn?.label;
            if (starts.endsConcentration && focus !== undefined) {
              // It names what you would lose, and only asks when there is something.
              const pick = await askChoice({
                title: `Start ${a.label}?`,
                detail: `You cannot concentrate while raging, so this ends ${focus}.`,
                options: [
                  { id: 'start', label: `${a.label} and end ${focus}` },
                  { id: 'keep', label: 'Keep concentrating' },
                ],
              });
              if (pick !== 'start') return;
            }
            stamp();
            triggerAction(a.economy, use.spends, a.label, use.regains, (d) => {
              if (starts.endsConcentration) setConcentration(d.play, undefined, hpNow);
              applyEffect(d.play, starts.build(randomId()), hpNow);
            });
          };
          const end = () => {
            if (started === undefined || recent()) return;
            stamp();
            update((d) => void endEffect(d.play, started.id, hpNow), `Ended ${started.name}`);
          };
          // A named start with no uses left says so, rather than a dead Use.
          const noneLeft = starts !== undefined && use.disabled;
          const useWord = noneLeft ? 'None left' : 'Use';
          const useVerb = noneLeft ? 'None left of' : 'Use';
          // Incapacitating conditions stop actions/bonus actions/reactions.
          // A rider takes none of those.
          const blocked = a.economy === 'none' ? [] : limits.noActions;
          const economyLabel =
            a.economy === 'bonus'
              ? 'bonus action'
              : a.economy === 'reaction'
                ? 'reaction'
                : 'action';
          // A feature with a chip per slot (summon with an action, command with a
          // bonus action) shows the same name twice, so each says its slot.
          const sharesName =
            sheet.actions.filter((b) => b.origin === a.origin && b.label === a.label).length > 1;
          const slot = sharesName
            ? economyLabel.charAt(0).toUpperCase() + economyLabel.slice(1)
            : undefined;
          const mechanics = [
            slot,
            a.note,
            a.save !== undefined
              ? `${a.save.dc === undefined ? '' : `DC ${a.save.dc} `}${a.save.targetAbility.toUpperCase()} save`
              : undefined,
            ...use.caption,
          ]
            .filter((s) => s !== undefined)
            .join(' · ');
          const name =
            info !== undefined ? (
              <FeatureInfoSheet
                title={info.title}
                subtitle={[a.origin, mechanics].filter((s) => s !== '').join(' · ')}
                entries={info.entries}
                trigger={
                  <button
                    type="button"
                    className={`min-h-6 max-w-full text-left text-body-strong wrap-anywhere ${RULES} underline-offset-4`}
                  >
                    {a.label}
                  </button>
                }
              />
            ) : (
              <span className="text-body-strong wrap-anywhere">{a.label}</span>
            );
          return (
            <div
              key={rowKey}
              // Ink, whatever the economy: green and blue outlines read as
              // statuses, and colour alone is no way to say which slot an
              // action spends (DS-001 TurnTracker). The Use button's
              // title says it.
              className={`min-h-15 ${ROW} py-2 pr-3 pl-4`}
            >
              <div className="min-w-0 flex-1 basis-32">
                <div className="flex flex-wrap items-center gap-x-1.5">
                  {name}
                  {/* Beside the name, not in it, so the name's button keeps its
                    accessible name. */}
                  <EconomyMark economy={a.economy} />
                  {blocked.length > 0 && (
                    <span
                      className="text-guide"
                      title={`${blocked.join(', ')}: you normally can't take ${
                        a.economy === 'action' ? 'an' : 'a'
                      } ${economyLabel}`}
                    >
                      <AlertTriangle size={14} />
                      {/* lucide hides the icon, so without this nothing is read. */}
                      <span className="sr-only">
                        {`${blocked.join(', ')}: you normally can't take ${
                          a.economy === 'action' ? 'an' : 'a'
                        } ${economyLabel}`}
                      </span>
                    </span>
                  )}
                </div>
                {mechanics !== '' && (
                  <div className="text-caption text-ink-muted wrap-anywhere">{mechanics}</div>
                )}
              </div>
              <div className={`${ROW_ACTIONS} gap-1.5`}>
                {a.roll !== undefined ? (
                  (() => {
                    const rollExpr = a.roll;
                    const savePart =
                      a.save !== undefined
                        ? `${a.save.dc === undefined ? '' : `DC ${a.save.dc} `}${a.save.targetAbility.toUpperCase()} save`
                        : undefined;
                    const spendOnRoll =
                      use.noButton || use.disabled
                        ? once
                          ? () =>
                              update(
                                (d) => markOnce(d, rowKey, opportunityInPlay()),
                                `Used ${a.label}`,
                              )
                          : undefined
                        : () => void trigger();
                    const rollNote =
                      !use.noButton && !use.disabled
                        ? `${use.title.replace(/^Use: /, '').replace(/^./, (c) => c.toUpperCase())}.`
                        : use.disabled
                          ? 'No uses left; rolls without spending.'
                          : once
                            ? 'Marks used for this turn.'
                            : undefined;
                    const rider = riderDamage(a, () => {
                      const struck = attackInPlay();
                      return {
                        kind: 'damage',
                        rollKind: 'damage',
                        label: a.label,
                        expr: rollExpr,
                        parts: savePart ?? '',
                        crit: struck?.crit === true && struck.by === doc.id,
                        extras: [],
                        addOwn: ownForThisRoll,
                        ...(rollNote === undefined ? {} : { note: rollNote }),
                        ...(spendOnRoll === undefined ? {} : { onLanded: spendOnRoll }),
                      };
                    });
                    const variant =
                      a.heals === true ? 'heal' : a.plainDice === true ? 'dice' : 'damage';
                    return (
                      <RollChip
                        expr={rollExpr}
                        label={a.label}
                        variant={variant}
                        damagePrompt={rider}
                        // For a weapon rider, payment runs through the chosen weapon's
                        // extra or the standalone option's `onLanded` (never twice).
                        onRolled={rider === undefined ? spendOnRoll : undefined}
                        promptParts={savePart}
                        promptNote={rollNote}
                        // Damage with no save is added to a hit (Sneak Attack, a
                        // smite), so a crit doubles it; a save's (Breath Weapon)
                        // or healing is no attack's.
                        withAttack={
                          variant === 'damage' && a.save === undefined ? attackDamage() : undefined
                        }
                      />
                    );
                  })()
                ) : flurry !== undefined && strikes !== undefined ? (
                  <>
                    <RollChip
                      expr="1d20"
                      display={`Strike ${String(strikes.made + 1)} of ${String(strikes.total)}`}
                      breakAfter="Strike"
                      label={`${a.label}, strike ${String(strikes.made + 1)} of ${String(strikes.total)}`}
                      variant="d20"
                      opens={(from, _landed, promptOnly) => flurry.again(from, rowKey, promptOnly)}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`End ${a.label}`}
                      onClick={() => {
                        endVolley(flurry.key(rowKey));
                        cancelHeld();
                      }}
                      title={`End ${a.label}: the strikes left are not made, and what it cost stays spent`}
                    >
                      End
                    </Button>
                  </>
                ) : started !== undefined ? (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`End ${a.label}`}
                    onClick={end}
                    title={`End ${started.name}: what it does stops, and the use stays spent`}
                  >
                    End
                  </Button>
                ) : use.noButton ? null : (
                  <Button
                    variant="outline"
                    size="sm"
                    // Its name starts with what it shows (WCAG 2.5.3).
                    aria-label={
                      slot === undefined
                        ? `${useVerb} ${a.label}`
                        : `${useVerb} ${a.label}, ${economyLabel}`
                    }
                    onClick={(event) => void trigger(event.currentTarget)}
                    disabled={use.disabled}
                    title={use.title}
                  >
                    {useWord}
                  </Button>
                )}
                {use.paid !== undefined && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={use.paid.ariaLabel}
                    onClick={() =>
                      use.paid !== undefined && triggerAction(a.economy, use.paid.spends, a.label)
                    }
                    disabled={use.paid.disabled}
                    title={use.paid.title}
                  >
                    {use.paid.label}
                  </Button>
                )}
                {use.restore !== undefined && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={use.restore.ariaLabel}
                    onClick={(event) => {
                      const { restore } = use;
                      if (restore === undefined) return;
                      if (restore.slot !== undefined) {
                        restoreWithSlot(event.currentTarget, restore, rowKey);
                      } else restoreUse(restore);
                    }}
                    disabled={use.restore.disabled}
                    title={use.restore.title}
                  >
                    Restore
                  </Button>
                )}
              </div>
              {/* Rage in heavy armor: said, never stopped. */}
              {starts?.inHeavyArmor !== undefined && sheet.heavyArmor !== undefined && (
                <span className="flex basis-full gap-1.5 text-caption text-guide">
                  <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                  {`${sheet.heavyArmor}: ${starts.inHeavyArmor}`}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </PlaySection>
  );
}
