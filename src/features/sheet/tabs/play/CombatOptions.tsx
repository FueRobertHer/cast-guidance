import type { DerivedSheet } from '@/engine/types';
import { capabilityKey } from '@/features/sheet/combatCapabilities';
import { plural } from '@/lib/describeRemoval';
import { FeatureInfoSheet } from '@/ui/FeatureInfoSheet';
import { listClass } from '@/ui/surfaces';
import { combatOptionCards } from './combatOptionCards';
import { PlaySection } from './PlaySection';
import { HELP, RULES } from './styles';

/**
 * Play's "Keep in mind" card: the features with no use count or action chip
 * of their own (Extra Attack, Martial Arts, Fey Ancestry, Divine Fury). Some
 * cost an action or a bonus action, some hold only while raging and the sheet
 * applies a few itself (Improved Critical), so the title and caption say
 * nothing of cost, timing or who applies them, and name no actions, so no one
 * looks here for actions (DS PlaySection). A rule that
 * grows by level is one line, at the step reached (`combatOptionCards`). Its
 * fold keeps the stored key `combat-options` from when it was named Combat
 * options.
 */
export function CombatOptions({ charId, sheet }: { charId: string; sheet: DerivedSheet }) {
  const actionNames = new Set(sheet.actions.map((a) => capabilityKey(a.label)));
  const caps = combatOptionCards(sheet.features, actionNames);
  if (caps.length === 0) return null;
  return (
    <PlaySection
      charId={charId}
      id="combat-options"
      title="Keep in mind"
      summary={plural(caps.length, 'feature')}
    >
      <p className={HELP}>Features to remember as they come up.</p>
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
