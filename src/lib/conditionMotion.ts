import { devicePref } from './devicePref';

/**
 * "Animate condition effects" in Settings: whether the signatures on attack
 * chips loop, on by default. They start on their own, last over five seconds
 * and run beside other content, so they need a way to stop (WCAG 2.2.2), and
 * the device's reduced-motion setting may not be one a player can reach for
 * this alone. Off leaves every colour and mark in its still pose.
 *
 * A preference of this device, not character data, so it lives in localStorage
 * like the theme.
 */
export const CONDITION_MOTION_KEY = 'cast-guidance:condition-motion';

export const conditionMotionPref = devicePref<boolean>({
  key: CONDITION_MOTION_KEY,
  parse: (raw) => raw !== 'off',
  serialize: (on) => (on ? null : 'off'),
  fallback: true,
});

export function setAnimateConditions(on: boolean): void {
  conditionMotionPref.set(on);
}

/** Whether condition effects animate, re-rendering when it changes here or in another tab. */
export function useAnimateConditions(): boolean {
  return conditionMotionPref.use();
}
