import type { D20Effects } from '@/engine/conditions';
import type { RollEffects } from '@/engine/playRules';
import type { PlayState } from '@/engine/types';
import { RollEffectCue } from '@/features/sheet/RollEffectCue';
import { quickRollFrom, useQuickRollHold } from '@/lib/quickRoll';
import type { DocUpdater } from '@/stores/characterSession';
import { rollFrom } from '@/stores/heldRoll';
import { Button } from '@/ui/Button';
import { D20Icon } from '@/ui/D20Icon';
import type { useIgnoreOnce } from '@/ui/d20Tests';
import { d20Ask, effectLines, noteLines } from '@/ui/d20Tests';
import { cardClass } from '@/ui/surfaces';

/** Death saving throws, while the character is dying. */
export function DeathSaves({
  play,
  update,
  deathEffects,
  deathRiders,
  ignore,
}: {
  play: PlayState;
  update: DocUpdater;
  deathEffects: D20Effects;
  deathRiders: RollEffects;
  ignore: ReturnType<typeof useIgnoreOnce>;
}) {
  const quickHold = useQuickRollHold();
  const rollDeathSave = (from: HTMLElement, promptOnly = false) =>
    (promptOnly ? rollFrom : quickRollFrom)(
      from,
      () =>
        d20Ask('1d20', {
          label: 'Death save',
          effects: deathEffects,
          ignored: ignore.take('death', deathEffects),
          // Bless reaches a death save; it is settled on the
          // spot, so nothing is offered after it.
          riders: { ...deathRiders, offers: [] },
        }),
      (r) =>
        update((d) => {
          const nat = r.meta?.d20?.natural;
          const saves = d.play.deathSaves;
          if (nat === 20) {
            // Natural 20: back up with 1 hit point.
            d.play.currentHp = 1;
            d.play.deathSaves = { success: 0, fail: 0 };
          } else if (nat === 1) {
            saves.fail = Math.min(3, saves.fail + 2);
          } else if (r.total >= 10) {
            saves.success = Math.min(3, saves.success + 1);
          } else {
            saves.fail = Math.min(3, saves.fail + 1);
          }
        }),
    );

  return (
    <section className={cardClass}>
      <div className="mb-2 text-heading text-danger">Death saving throws</div>
      <div className="mb-2 -mx-1">
        <RollEffectCue
          lines={effectLines(deathEffects, deathRiders.advantage)}
          notes={noteLines(deathEffects)}
          rolls="death save"
          ignored={ignore.armed('death')}
          onIgnore={() => ignore.toggle('death')}
        />
      </div>
      {/* Successes over failures, each circle in a 44px target
              (A11Y-002); Roll save wraps under them on a narrow phone. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {(['success', 'fail'] as const).map((kind) => (
            <div key={kind} className="flex items-center">
              <span className="w-14 text-caption text-ink-muted capitalize">{kind}</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`Death save ${kind} ${n}`}
                  aria-pressed={play.deathSaves[kind] >= n}
                  onClick={() =>
                    update((d) => {
                      d.play.deathSaves[kind] = d.play.deathSaves[kind] >= n ? n - 1 : n;
                    })
                  }
                  className="tap rounded-full"
                >
                  {/* Marked: filled `heal` or `danger`. Unmarked: an empty
                          `line-strong` ring, so the two differ in shape. */}
                  <span
                    aria-hidden="true"
                    className={`size-5 rounded-full border-2 ${
                      play.deathSaves[kind] >= n
                        ? kind === 'success'
                          ? 'border-heal bg-heal'
                          : 'border-danger bg-danger'
                        : 'border-line-strong'
                    }`}
                  />
                </button>
              ))}
            </div>
          ))}
        </div>
        <Button
          variant="brand"
          size="sm"
          // Asked in the roll prompt like any d20 test, so a DM's
          // advantage can be picked there; tapped again, it rolls.
          onClick={(event) => rollDeathSave(event.currentTarget)}
          {...quickHold((el) => rollDeathSave(el, true))}
          title="Roll a death save: successes and failures fill in automatically (nat 1 = two failures, nat 20 = back up on 1 HP)"
        >
          {/* The one next step while dying, so the one `brand` button. */}
          <D20Icon size={16} /> Roll save
        </Button>
      </div>
    </section>
  );
}
