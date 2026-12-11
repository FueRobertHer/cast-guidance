import { setAnimateConditions, useAnimateConditions } from '@/lib/conditionMotion';
import { SettingSwitch } from '@/ui/SettingSwitch';

/**
 * "Animate condition effects" (WCAG 2.2.2): the one thing in the app that moves
 * at rest can be stopped here, whatever the device's reduced-motion setting
 * says. The colours and marks stay in their still poses.
 */
export function ConditionMotionSwitch() {
  return (
    <SettingSwitch
      label="Animate condition effects"
      hint="Conditions keep moving on the rolls and stats they change. Off keeps their colours and marks, held still."
      on={useAnimateConditions()}
      onChange={setAnimateConditions}
    />
  );
}
