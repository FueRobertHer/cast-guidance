// @vitest-environment jsdom
// How long finished roll results stay is a preference of this device, carried
// in a full backup. Through the real functions, so a key that drifts between
// the preference and the backup's list fails here. A restore does not reload
// the app, so an open screen must hear the restored value at once.
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getRollToastDismiss,
  ROLL_TOAST_DISMISS_KEY,
  setRollToastDismiss,
  useRollToastDismiss,
} from '@/lib/rollToastDismissPref';
import { db } from './db';

vi.mock('@/data5e/registry', () => ({ invalidateRegistry: vi.fn() }));

const { exportFullBackup, parseFullBackup, restoreFullBackup } = await import('./backup');

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  setRollToastDismiss(6);
  localStorage.clear();
});

const roundTrip = async () => parseFullBackup(JSON.parse(JSON.stringify(await exportFullBackup())));

function Probe() {
  return createElement('span', { 'data-testid': 'shown' }, String(useRollToastDismiss()));
}
const shown = () => screen.getByTestId('shown').textContent;

describe('roll toast auto-dismiss in a full backup', () => {
  it('carries a length and off, and a restore applies each in an open tab', async () => {
    setRollToastDismiss(10);
    const tenSeconds = await roundTrip();
    expect(tenSeconds.settings).toContainEqual({ key: ROLL_TOAST_DISMISS_KEY, value: '10' });
    setRollToastDismiss('off');
    const off = await roundTrip();
    expect(off.settings).toContainEqual({ key: ROLL_TOAST_DISMISS_KEY, value: 'off' });

    render(createElement(Probe));
    expect(shown()).toBe('off');
    await act(() => restoreFullBackup(tenSeconds, 'merge'));
    expect(getRollToastDismiss()).toBe(10);
    expect(shown()).toBe('10');
    await act(() => restoreFullBackup(off, 'merge'));
    expect(localStorage.getItem(ROLL_TOAST_DISMISS_KEY)).toBe('off');
    expect(shown()).toBe('off');
  });

  it('leaves the choice as it is for a value it does not accept', async () => {
    const backup = await roundTrip();
    setRollToastDismiss(15);
    for (const value of ['1', '61', '2.5', 'abc', 'Off', '']) {
      await act(() =>
        restoreFullBackup(
          { ...backup, settings: [...backup.settings, { key: ROLL_TOAST_DISMISS_KEY, value }] },
          'merge',
        ),
      );
      expect(getRollToastDismiss(), value).toBe(15);
      expect(localStorage.getItem(ROLL_TOAST_DISMISS_KEY), value).toBe('15');
    }
  });

  it('goes back to 6 seconds in an open tab on a replace from a backup without it', async () => {
    const backup = await roundTrip();
    expect(backup.settings.some((row) => row.key === ROLL_TOAST_DISMISS_KEY)).toBe(false);

    setRollToastDismiss('off');
    render(createElement(Probe));
    expect(shown()).toBe('off');
    await act(() => restoreFullBackup(backup, 'replace'));
    expect(localStorage.getItem(ROLL_TOAST_DISMISS_KEY)).toBeNull();
    expect(shown()).toBe('6');
  });
});
