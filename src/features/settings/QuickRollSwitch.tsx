import { setQuickRoll, useQuickRoll } from '@/lib/quickRoll';
import { SettingSwitch } from '@/ui/SettingSwitch';

/**
 * "Quick roll": lets experienced players roll plain d20 tests (checks, saves,
 * skills, initiative, death saves, weapon attacks and cantrip attacks) on a
 * single tap. Right-click or press-and-hold still opens the prompt for
 * advantage or disadvantage; slot-spending spells always open the cast prompt.
 */
export function QuickRollSwitch() {
  return (
    <SettingSwitch
      label="Quick roll"
      hint="Tap once for a normal roll. Right-click or hold for advantage or disadvantage."
      on={useQuickRoll()}
      onChange={setQuickRoll}
    />
  );
}
