import type { DerivedSheet } from '@/engine/types';
import { capabilityKey } from '@/features/sheet/combatCapabilities';
import { plural } from '@/lib/describeRemoval';
import { FeatureInfoSheet } from '@/ui/FeatureInfoSheet';
import { listClass } from '@/ui/surfaces';
import { combatOptionCards } from './combatOptionCards';
import { PlaySection } from './PlaySection';
import { HELP, RULES } from './styles';

/**
 * Passive combat options: what the character can always do (Extra Attack,
 * Magic Resistance) that is not a limited-use action chip already. A rule
 * that grows by level is one line, at the step reached (`combatOptionCards`).
 */
export function CombatOptions({ charId, sheet }: { charId: string; sheet: DerivedSheet }) {
  const actionNames = new Set(sheet.actions.map((a) => capabilityKey(a.label)));
  const caps = combatOptionCards(sheet.features, actionNames);
  if (caps.length === 0) return null;
  return (
    <PlaySection
      charId={charId}
      id="combat-options"
      title="Combat options"
      summary={plural(caps.length, 'option')}
    >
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
    </PlaySection>
  );
}
