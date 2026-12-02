import { describe, expect, it } from 'vitest';
import { sheetTab, tabRolls, tabTitle } from './SheetLayout';

const base = '/c/996e8de4';

describe('sheetTab', () => {
  it('reads the empty segment on the index route (Play)', () => {
    expect(sheetTab(base, base)).toBe('');
    expect(sheetTab(base, `${base}/`)).toBe('');
  });

  it('reads the child segment on every other tab', () => {
    for (const tab of ['stats', 'inventory', 'spells', 'features', 'build']) {
      expect(sheetTab(base, `${base}/${tab}`), tab).toBe(tab);
    }
  });
});

describe('tabRolls', () => {
  it('shows the header dice tray trigger on every sheet tab', () => {
    for (const path of [
      base,
      `${base}/stats`,
      `${base}/spells`,
      `${base}/inventory`,
      `${base}/features`,
    ]) {
      expect(tabRolls(sheetTab(base, path)), path).toBe(true);
    }
  });

  it('drops it on Build and unknown segments', () => {
    for (const tab of ['build', 'nope']) {
      expect(tabRolls(sheetTab(base, `${base}/${tab}`)), tab).toBe(false);
    }
  });
});

describe('tabTitle', () => {
  it('names each tab for the document title, not the tab bar', () => {
    expect(tabTitle('')).toBe('Play');
    expect(tabTitle('inventory')).toBe('Inventory');
    expect(tabTitle('features')).toBe('Features');
    expect(tabTitle('build')).toBe('Build');
  });

  it('has no name for a segment that is not a tab', () => {
    expect(tabTitle('nope')).toBeUndefined();
  });
});
