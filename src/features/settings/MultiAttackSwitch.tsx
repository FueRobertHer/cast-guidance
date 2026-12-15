import { setMultiAttackBatch, useMultiAttackBatch } from '@/lib/multiAttackPref';
import { SettingSwitch } from '@/ui/SettingSwitch';

/**
 * "Roll multi-attacks all at once": off, rays, beams and an Attack action's
 * remaining attacks are rolled one by one. On, the roll prompt starts on
 * rolling them together. Either way the prompt can switch for one roll.
 */
export function MultiAttackSwitch() {
  return (
    <SettingSwitch
      label="Roll multi-attacks all at once"
      hint="Roll all rays, beams or remaining attacks together instead of one by one. You can still switch for one roll."
      on={useMultiAttackBatch()}
      onChange={setMultiAttackBatch}
    />
  );
}
