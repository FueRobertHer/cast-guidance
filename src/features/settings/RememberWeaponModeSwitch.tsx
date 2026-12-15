import { setRememberWeaponMode, useRememberWeaponMode } from '@/lib/weaponModePref';
import { SettingSwitch } from '@/ui/SettingSwitch';

/**
 * "Remember weapon mode": off, every fresh attack or damage tap starts
 * one-handed (or as the attack it follows was made). On, each weapon starts
 * the way it was last rolled: two-handed, thrown or one-handed.
 */
export function RememberWeaponModeSwitch() {
  return (
    <SettingSwitch
      label="Remember weapon mode"
      hint="Each weapon starts one-handed, two-handed or thrown, as you last used it."
      on={useRememberWeaponMode()}
      onChange={setRememberWeaponMode}
    />
  );
}
