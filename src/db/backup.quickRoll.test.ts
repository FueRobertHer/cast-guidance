// @vitest-environment jsdom
// Quick Roll is a preference of this device, carried in a full backup. Through
// the real functions, so a key that drifts between the preference and the
// backup's allowlist fails here (it did: the allowlist named a key Quick Roll
// never wrote). A restore does not reload the app, so the switch and the roll
// buttons must hear the restored value at once.
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isQuickRoll, setQuickRoll, useQuickRoll } from '@/lib/quickRoll';
import { QUICK_ROLL_KEY } from '@/lib/quickRollKey';
import { db } from './db';

vi.mock('@/data5e/registry', () => ({ invalidateRegistry: vi.fn() }));

const { exportFullBackup, parseFullBackup, restoreFullBackup } = await import('./backup');

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  setQuickRoll(false);
  localStorage.clear();
});

const roundTrip = async () => parseFullBackup(JSON.parse(JSON.stringify(await exportFullBackup())));

function Probe() {
  return createElement('span', { 'data-testid': 'on' }, String(useQuickRoll()));
}
const shown = () => screen.getByTestId('on').textContent;

describe('Quick Roll in a full backup', () => {
  it('is carried, and a restore turns it on in an open tab', async () => {
    setQuickRoll(true);
    const backup = await roundTrip();
    expect(backup.settings).toContainEqual({ key: QUICK_ROLL_KEY, value: '1' });

    setQuickRoll(false);
    render(createElement(Probe));
    expect(shown()).toBe('false');
    await act(() => restoreFullBackup(backup, 'merge'));
    expect(isQuickRoll()).toBe(true);
    expect(shown()).toBe('true');
  });

  it('reads a hand-edited value in a backup by the same rule as the switch', async () => {
    const backup = await roundTrip();
    const withValue = (value: string) => ({
      ...backup,
      settings: [...backup.settings, { key: QUICK_ROLL_KEY, value }],
    });
    await act(() => restoreFullBackup(withValue('on'), 'merge'));
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');

    await act(() => restoreFullBackup(withValue('0'), 'merge'));
    expect(isQuickRoll()).toBe(false);
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBeNull();
  });

  it('is turned off in an open tab by a replace from a backup without it', async () => {
    const backup = await roundTrip();
    expect(backup.settings.some((row) => row.key === QUICK_ROLL_KEY)).toBe(false);

    setQuickRoll(true);
    render(createElement(Probe));
    expect(shown()).toBe('true');
    await act(() => restoreFullBackup(backup, 'replace'));
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBeNull();
    expect(shown()).toBe('false');
  });
});
