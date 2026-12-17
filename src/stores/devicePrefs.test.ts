import { describe, expect, it } from 'vitest';
import { devicePrefKeys } from '@/lib/devicePref';
import {
  getRollToastDismiss,
  ROLL_TOAST_DISMISS_KEY,
  setRollToastDismiss,
} from '@/lib/rollToastDismissPref';
import { BACKED_UP_PREFS } from './devicePrefs';
import list from './devicePrefs.ts?raw';

// The text of every production source by its path under `src/`.
const sources = Object.fromEntries(
  Object.entries(
    import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>,
  ).map(([path, text]) => [
    path.startsWith('./') ? `stores/${path.slice(2)}` : path.slice(3),
    text,
  ]),
);

describe('the backed-up preference list', () => {
  it('names each key once', () => {
    const keys = BACKED_UP_PREFS.map((pref) => pref.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((key) => key.startsWith('cast-guidance:'))).toBe(true);
  });

  it('holds every preference a devicePref( call makes', () => {
    const listed = new Set(BACKED_UP_PREFS.map((pref) => pref.key));
    const missing = devicePrefKeys().filter((key) => !listed.has(key));
    expect(missing).toEqual([]);
  });

  it('restores the roll toast auto-dismiss only from off or whole seconds from 2 to 60', () => {
    const pref = BACKED_UP_PREFS.find((p) => p.key === ROLL_TOAST_DISMISS_KEY);
    if (pref === undefined) throw new Error('the roll toast auto-dismiss is not backed up');
    try {
      pref.restore('15');
      expect(getRollToastDismiss()).toBe(15);
      // A value from a newer build, or a hand-edited one, leaves the choice as it is.
      for (const raw of ['', 'never', '1', '61', '7.5', 'NaN']) {
        pref.restore(raw);
        expect(getRollToastDismiss(), raw).toBe(15);
      }
      pref.restore('off');
      expect(getRollToastDismiss()).toBe('off');
      // A backup without the key brings back the default.
      pref.restore(null);
      expect(getRollToastDismiss()).toBe(6);
    } finally {
      setRollToastDismiss(6);
    }
  });

  it('imports every module that calls devicePref(, so none is left out by a missed import', () => {
    const callers = Object.entries(sources)
      .filter(
        ([path, text]) =>
          path !== 'lib/devicePref.ts' &&
          path !== 'stores/devicePrefs.ts' &&
          /\bdevicePref\s*[<(]/.test(text),
      )
      .map(([path]) => path.replace(/\.tsx?$/, ''));
    // Guards against a glob mistake that finds nothing.
    expect(callers.length).toBeGreaterThanOrEqual(4);
    for (const path of callers) {
      const alias = `@/${path}'`;
      const sibling = path.startsWith('stores/') ? `./${path.slice(7)}'` : undefined;
      expect(
        list.includes(alias) || (sibling !== undefined && list.includes(sibling)),
        `${path} calls devicePref( but stores/devicePrefs.ts does not import it`,
      ).toBe(true);
    }
  });
});
