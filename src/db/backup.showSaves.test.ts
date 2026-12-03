// @vitest-environment jsdom
// "Saving throws on Play" is one setting for every character, carried in a
// full backup. Through the real functions, so a key that drifted between the
// preference and the backup's allowlist fails here. A restore does not reload
// the app, so an open Play tab must hear the restored value at once.
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collapsedKey,
  isShowSaves,
  SHOW_SAVES_KEY,
  setSectionCollapsed,
  setShowSaves,
  useShowSaves,
} from '@/lib/playPrefs';
import { db } from './db';

vi.mock('@/data5e/registry', () => ({ invalidateRegistry: vi.fn() }));

const { exportFullBackup, parseFullBackup, restoreFullBackup } = await import('./backup');

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  setShowSaves(false);
  localStorage.clear();
});

const roundTrip = async () => parseFullBackup(JSON.parse(JSON.stringify(await exportFullBackup())));

function Probe() {
  return createElement('span', { 'data-testid': 'on' }, String(useShowSaves()));
}
const shown = () => screen.getByTestId('on').textContent;

describe('saving throws on Play in a full backup', () => {
  it('is carried, and a restore turns it on in an open tab', async () => {
    setShowSaves(true);
    const backup = await roundTrip();
    expect(backup.settings).toContainEqual({ key: SHOW_SAVES_KEY, value: '1' });

    setShowSaves(false);
    render(createElement(Probe));
    expect(shown()).toBe('false');
    await act(() => restoreFullBackup(backup, 'merge'));
    expect(isShowSaves()).toBe(true);
    expect(shown()).toBe('true');
  });

  it('is turned off in an open tab by a replace from a backup without it', async () => {
    const backup = await roundTrip();
    expect(backup.settings.some((row) => row.key === SHOW_SAVES_KEY)).toBe(false);

    setShowSaves(true);
    render(createElement(Probe));
    expect(shown()).toBe('true');
    await act(() => restoreFullBackup(backup, 'replace'));
    expect(localStorage.getItem(SHOW_SAVES_KEY)).toBeNull();
    expect(shown()).toBe('false');
  });

  it("leaves a character's folded sections on this device", async () => {
    setSectionCollapsed('c1', 'spells', true);
    const backup = await roundTrip();
    expect(backup.settings.some((row) => row.key === collapsedKey('c1'))).toBe(false);
  });
});
