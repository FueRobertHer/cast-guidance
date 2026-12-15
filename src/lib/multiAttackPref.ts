import { devicePref } from './devicePref';

/**
 * "Roll multi-attacks all at once" in Settings: off by default, so Scorching
 * Ray's rays, Eldritch Blast's beams and an Attack action's remaining attacks
 * are rolled one by one. On, the roll prompt starts on rolling them together;
 * either way the prompt can switch for one roll. A preference of this device,
 * as Quick Roll is, carried in a full backup.
 */
export const MULTI_ATTACK_BATCH_KEY = 'cast-guidance:multi-attack-batch';

export const multiAttackBatchPref = devicePref<boolean>({
  key: MULTI_ATTACK_BATCH_KEY,
  parse: (raw) => raw === '1',
  serialize: (on) => (on ? '1' : null),
  fallback: false,
});

/** Whether multi-attacks start on rolling all at once on this device. */
export function isMultiAttackBatch(): boolean {
  return multiAttackBatchPref.get();
}

/** Turns "Roll multi-attacks all at once" on or off, and tells the screens that show it. */
export function setMultiAttackBatch(on: boolean): void {
  multiAttackBatchPref.set(on);
}

/** Whether multi-attacks roll all at once, re-rendering when it changes here or in another tab. */
export function useMultiAttackBatch(): boolean {
  return multiAttackBatchPref.use();
}
