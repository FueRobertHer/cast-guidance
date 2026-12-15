import { devicePref, devicePrefFamily } from './devicePref';
import { PLAY_PREFIX, playKeyPrefix } from './playPrefs';

/**
 * The ways a weapon attacks, as the roll and damage prompts offer them: in one
 * hand (`1h`), in two (`2h`, a versatile weapon's larger die), or thrown (a
 * melee weapon with the thrown property, making a ranged attack). A ranged
 * weapon's shot, a dart's throw included, is `1h`: it has no other way.
 */
export type WeaponMode = '1h' | '2h' | 'thrown';

/**
 * "Remember weapon mode" in Settings: off by default, so every fresh attack
 * and damage tap starts one-handed. On, each weapon starts on the way it was
 * last rolled or picked, per character. A preference of this device, as
 * Quick Roll is, carried in a full backup.
 */
export const REMEMBER_WEAPON_MODE_KEY = 'cast-guidance:remember-weapon-mode';

export const rememberWeaponModePref = devicePref<boolean>({
  key: REMEMBER_WEAPON_MODE_KEY,
  parse: (raw) => raw === '1',
  serialize: (on) => (on ? '1' : null),
  fallback: false,
});

/** Turns "Remember weapon mode" on or off, and tells the screens that show it. */
export function setRememberWeaponMode(on: boolean): void {
  rememberWeaponModePref.set(on);
}

/** Whether "Remember weapon mode" is on, re-rendering when it changes here or in another tab. */
export function useRememberWeaponMode(): boolean {
  return rememberWeaponModePref.use();
}

/**
 * The modes remembered for one character's weapons: a JSON map of weapon key
 * (its equipment entry's id, else the attack's name) to mode, under the
 * character's Play prefix, so deleting the character or Reset clears it.
 */
const modes = devicePrefFamily(PLAY_PREFIX);

const modesKey = (charId: string) => `${playKeyPrefix(charId)}weaponModes`;

const isMode = (v: unknown): v is WeaponMode => v === '1h' || v === '2h' || v === 'thrown';

function readModes(charId: string): Record<string, WeaponMode> {
  const raw = modes.read(modesKey(charId));
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => isMode(v))) as Record<
      string,
      WeaponMode
    >;
  } catch {
    return {};
  }
}

/**
 * The mode a fresh tap on a weapon starts on: the one remembered for it, when
 * the setting is on and the weapon still attacks that way (`offered`), else
 * one-handed.
 */
export function startingWeaponMode(
  charId: string,
  weaponKey: string,
  offered: readonly WeaponMode[],
): WeaponMode {
  if (!rememberWeaponModePref.get()) return '1h';
  const kept = readModes(charId)[weaponKey];
  return kept !== undefined && offered.includes(kept) ? kept : '1h';
}

/**
 * Keeps the mode a weapon was just rolled or picked in, while the setting is
 * on. One-handed is the start anyway, so it leaves no entry, and a character
 * with none leaves no key.
 */
export function noteWeaponMode(charId: string, weaponKey: string, mode: WeaponMode): void {
  if (!rememberWeaponModePref.get()) return;
  const all = readModes(charId);
  if (mode === '1h') delete all[weaponKey];
  else all[weaponKey] = mode;
  modes.write(modesKey(charId), Object.keys(all).length === 0 ? null : JSON.stringify(all));
}
