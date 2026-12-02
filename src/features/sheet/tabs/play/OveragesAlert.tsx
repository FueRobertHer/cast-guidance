import { AlertTriangle } from 'lucide-react';
import type { conditionMaxHp } from '@/engine/conditions';
import { idleChargePools } from '@/engine/curated/itemCharges';
import type { DerivedSheet } from '@/engine/types';
import type { PlayStateOverage } from '@/features/sheet/playStateLimits';
import { clampPlayStateToMax } from '@/features/sheet/playStateLimits';
import type { useSpellData } from '@/features/sheet/spellData';
import type { DocUpdater } from '@/stores/characterSession';
import { BannerAction } from '@/ui/Banner';

/** Tracked values a build change or exhaustion left above their new limits. */
export function OveragesAlert({
  sheet,
  update,
  overages,
  entities,
  maxHp,
}: {
  sheet: DerivedSheet;
  update: DocUpdater;
  overages: PlayStateOverage[];
  entities: ReturnType<typeof useSpellData>['entities'];
  maxHp: ReturnType<typeof conditionMaxHp>;
}) {
  return (
    <section className="rounded-control bg-guide-soft p-3" role="alert">
      <p className="flex items-center gap-2 text-body-strong">
        <AlertTriangle size={16} className="shrink-0 text-guide" />
        Some tracked values are above their new limits
      </p>
      <p className="mt-0.5 text-caption text-ink-muted">
        A build change or exhaustion lowered these. You can keep them as-is (house rule) or bring
        them back within range.
      </p>
      <ul className="mt-2 flex flex-col gap-0.5 text-caption">
        {overages.map((o) => (
          <li key={`${o.kind}:${o.label}`}>
            {o.label}: <span className="tabular-nums">{o.current}</span> → max{' '}
            <span className="tabular-nums">{o.max}</span>
          </li>
        ))}
      </ul>
      {/* The guide ground's own action, as on a guide banner: an outline
              would sit under 3:1 on the tint. */}
      <BannerAction
        tone="guide"
        onClick={() =>
          update((d) =>
            clampPlayStateToMax(
              d.play,
              sheet,
              idleChargePools(d, sheet.resources, entities),
              maxHp.value,
            ),
          )
        }
        className="mt-1 -mb-1.5 -ml-1.5"
      >
        Bring within limits
      </BannerAction>
    </section>
  );
}
