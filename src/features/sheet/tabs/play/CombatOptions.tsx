import type { DerivedSheet } from '@/engine/types';
import { capabilityKey } from '@/features/sheet/combatCapabilities';
import { plural } from '@/lib/describeRemoval';
import { FeatureInfoSheet } from '@/ui/FeatureInfoSheet';
import { listClass } from '@/ui/surfaces';
import { combatOptionCards } from './combatOptionCards';
import { PlaySection } from './PlaySection';
import { HELP, RULES } from './styles';

/**
 * Play's "Always on" card: the passive features a player never presses
 * (Extra Attack, Fey Ancestry, Magic Resistance) that are not a limited-use
 * action chip already, titled and captioned so no one looks here for actions
 * (DS PlaySection). A rule that grows by level is one line, at the step
 * reached (`combatOptionCards`). Its fold keeps the stored key
 * `combat-options` from when it was named Combat options.
 */
export function CombatOptions({ charId, sheet }: { charId: string; sheet: DerivedSheet }) {
  const actionNames = new Set(sheet.actions.map((a) => capabilityKey(a.label)));
  const caps = combatOptionCards(sheet.features, actionNames);
  if (caps.length === 0) return null;
  return (
    <PlaySection
      charId={charId}
      id="combat-options"
      title="Always on"
      summary={plural(caps.length, 'feature')}
    >
      <p className={HELP}>Features that work without an action.</p>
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
