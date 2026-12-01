import type { DerivedSheet } from '@/engine/types';
import { capabilityKey, collectCapabilityCards } from '@/features/sheet/combatCapabilities';
import { FeatureInfoSheet } from '@/ui/FeatureInfoSheet';
import { listClass } from '@/ui/surfaces';
import { H2, HELP, RULES } from './styles';

/**
 * Passive combat options: what the character can always do (Extra Attack,
 * Magic Resistance) that is not a limited-use action chip already.
 */
export function CombatOptions({ sheet }: { sheet: DerivedSheet }) {
  const actionNames = new Set(sheet.actions.map((a) => capabilityKey(a.label)));
  const caps = collectCapabilityCards(sheet.features, actionNames);
  if (caps.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className={H2}>Combat options</h2>
      <p className={HELP}>Things you can always do.</p>
      <div className={listClass}>
        {caps.map((cap) => (
          <FeatureInfoSheet
            key={cap.key}
            title={cap.name}
            subtitle={cap.origin}
            entries={cap.entries}
            trigger={
              <button
                type="button"
                className="flex min-h-14 flex-col justify-center px-4 py-2 text-left"
              >
                <span className={`text-body-strong ${RULES} underline-offset-4`}>{cap.name}</span>
                <span className="text-caption text-ink-muted">{cap.blurb}</span>
              </button>
            }
          />
        ))}
      </div>
    </section>
  );
}
