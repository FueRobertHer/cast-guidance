import { RefreshCw } from 'lucide-react';
import { type HpLimits, newTurn } from '@/engine/effectLife';
import type { DerivedSheet, PlayState } from '@/engine/types';
import { momentLines, newTurnLines, withMoments } from '@/features/sheet/effectsInPlay';
import type { DocUpdater } from '@/stores/characterSession';
import { type Notice, notify } from '@/stores/notices';
import { Button } from '@/ui/Button';
import { EconomyIcon } from '@/ui/EconomyIcon';
import { cardClass } from '@/ui/surfaces';

/** The turn tracker: the action economy of this turn. */
export function TurnCard({
  sheet,
  play,
  update,
  hpNow,
  attacksAllowed,
}: {
  sheet: DerivedSheet;
  play: PlayState;
  update: DocUpdater;
  hpNow: HpLimits;
  attacksAllowed: (p: PlayState) => number;
}) {
  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="text-heading">This turn</h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // What starts or ends with the turn, said in the toast after.
            let said: Notice | null = null;
            update((d) => {
              const extraBack = d.play.turn?.extra ?? [];
              d.play.turn = { action: false, bonus: false, reaction: false };
              // A start-of-turn moment's lines join the rest, with its tone
              // (a warning warns) and where it came from.
              const { moments, ...turn } = newTurn(d.play, hpNow);
              const lines = newTurnLines(turn, extraBack, d.play.tempHp);
              if (lines.length > 0 || (moments !== undefined && momentLines(moments).length > 0))
                said = withMoments(
                  { title: 'New turn', detail: lines.join(' · '), tone: 'info' },
                  moments,
                );
            }, 'New turn');
            if (said !== null) notify(said);
          }}
          className="-my-1 -mr-1 ml-auto"
          title="Reset action, bonus action, and reaction"
        >
          <RefreshCw size={16} aria-hidden="true" /> New turn
        </Button>
      </div>
      {/* Wraps where the row is too narrow for all three (large text)
            instead of pushing the page sideways (A11Y-003). */}
      <div className="mt-3 flex flex-wrap gap-2">
        {(
          [
            ['action', 'Action'],
            ['bonus', 'Bonus action'],
            ['reaction', 'Reaction'],
          ] as const
        ).map(([key, label]) => {
          const used = play.turn?.[key] ?? false;
          // Extra Attack: how many of the Attack action's attacks are made.
          const made = play.turn?.attacks ?? 0;
          const allowed = attacksAllowed(play);
          const attacksWords =
            allowed > 1 && made > 0 && used
              ? made <= allowed
                ? `${String(made)} of ${String(allowed)} attacks`
                : `${String(made)} attacks, ${String(allowed)} this turn`
              : undefined;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={used}
              onClick={() =>
                update((d) => {
                  const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
                  turn[key] = !turn[key];
                  d.play.turn = turn;
                })
              }
              // Three equal slots, so all ink (DS-001 TurnTracker): ready is
              // an outline, used fills and strikes the name. The mark says
              // the state in place of a word (plan PR 15): filled while ready,
              // hollow once used. A toggle keeps its name whatever its state
              // (aria-pressed says it), so nothing in the name changes.
              className={`flex min-h-15 flex-1 flex-col items-center justify-center gap-0.5 rounded-control px-2 text-label transition-colors duration-120 ${
                used
                  ? 'bg-surface-raised text-ink-muted'
                  : 'text-ink ring ring-line-strong ring-inset hover:bg-surface-raised'
              }`}
              title={
                used ? `${label} used: tap to undo` : `Tap when you use your ${label.toLowerCase()}`
              }
            >
              {/* Each tile's mark above its name (Action's flat-top hexagon,
                  Bonus action's triangle, Reaction's diamond), so this card
                  is the key to the marks on the rows below. It takes the
                  tile's colour: ink while ready, ink-muted once used. */}
              <span aria-hidden="true" className="flex h-4.5 items-center">
                <EconomyIcon economy={key} filled={!used} size={18} />
              </span>
              <span className={used ? 'line-through decoration-[1.5px]' : undefined}>{label}</span>
              {/* Only Action has a caption: how many of its attacks are made. */}
              {key === 'action' && attacksWords !== undefined && (
                <span
                  aria-hidden="true"
                  className="font-normal text-[0.6875rem] text-ink-muted leading-3.5"
                >
                  {attacksWords}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {/* A box an effect adds (Haste's action), outlined in heal green for
            the effect, which each new turn resets. Its note says what it can
            do, used or not: it is part of the toggle's name, which must not
            change when it is pressed. */}
      {sheet.extraActions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {sheet.extraActions.map((x) => {
            const used = play.turn?.extra?.includes(x.label) ?? false;
            return (
              <button
                key={x.label}
                type="button"
                aria-pressed={used}
                onClick={() =>
                  update((d) => {
                    const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
                    const extra = (turn.extra ?? []).filter((e) => e !== x.label);
                    if (!used) extra.push(x.label);
                    if (extra.length > 0) turn.extra = extra;
                    else delete turn.extra;
                    d.play.turn = turn;
                  })
                }
                className={`flex min-h-15 flex-1 flex-col items-center justify-center gap-0.5 rounded-control px-3 py-2 text-center text-label transition-colors duration-120 ${
                  used
                    ? 'bg-surface-raised text-ink-muted'
                    : 'text-ink ring-[1.5px] ring-heal ring-inset hover:bg-surface-raised'
                }`}
                title={used ? `${x.label} used: tap to undo` : `Tap when you use your ${x.label}`}
              >
                {/* The mark of the slot it is one more of, as on the tile
                    above for that slot (Haste's takes Action's hexagon), with
                    a plus: heal green while ready, ink-muted once used. */}
                <span
                  aria-hidden="true"
                  className={`flex h-4.5 items-center ${used ? '' : 'text-heal'}`}
                >
                  <EconomyIcon economy={x.economy} filled={!used} extra size={18} />
                </span>
                <span className={used ? 'line-through decoration-[1.5px]' : undefined}>
                  {x.label}
                </span>
                {x.note !== undefined && (
                  <span className="font-normal text-[0.6875rem] text-ink-muted leading-3.5">
                    {x.note}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
