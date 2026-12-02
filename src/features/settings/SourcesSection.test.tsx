// @vitest-environment jsdom
// A11Y-001: the active preset chip was shown only by its border colour.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SourcePolicy } from '@/data5e/sourceFilter';

const state = vi.hoisted(() => ({
  policy: { mode: 'all', except: [] } as SourcePolicy,
  counts: new Map<string, number>(),
}));

// No stored policy and no homebrew: the section reads the stubbed policy & counts.
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => [] }));
vi.mock('@/data5e/hooks', () => ({ useRegistry: () => null }));
// The section reads the registry for itself, with the stored rows it read it for.
const books = vi.hoisted(() => ({ counts: new Map<string, number>() }));
vi.mock('@/data5e/registry', () => ({
  getRegistry: () =>
    Promise.resolve({ sourceCounts: () => (state.counts.size > 0 ? state.counts : books.counts) }),
}));
vi.mock('@/data5e/sourceFilter', async (actual) => ({
  ...(await actual<typeof import('@/data5e/sourceFilter')>()),
  useSourcePolicy: () => state.policy,
}));

import { ALLOW_ALL, DEFAULT_SOURCE_POLICY } from '@/data5e/sourceFilter';
import { setHomebrewSourceNames } from '@/data5e/sourceNames';
import { SourcesSection } from './SourcesSection';

beforeEach(() => {
  state.policy = ALLOW_ALL;
  state.counts = new Map();
  books.counts = new Map();
});

afterEach(() => {
  cleanup();
  books.counts = new Map();
  state.counts = new Map();
  setHomebrewSourceNames(new Map());
});

describe('SourcesSection presets', () => {
  it('reports the matching preset as pressed and the rest as not', async () => {
    render(<SourcesSection />);
    expect(await screen.findByRole('button', { name: 'Everything', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '2014 core only', pressed: false })).toBeTruthy();
  });

  it('displays the partnered group unchecked under the fresh-install default policy', async () => {
    state.policy = DEFAULT_SOURCE_POLICY;
    state.counts = new Map([
      ['XPHB', 42],
      ['WoW', 18],
    ]);
    render(<SourcesSection />);

    expect(
      await screen.findByText(
        'Default: official books and your homebrew, without playtest or partnered content.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Showing 1 of 2 downloaded sources.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Everything', pressed: false })).toBeTruthy();
    expect(screen.getByText('Partnered & third-party')).toBeTruthy();

    const coreBox = screen.getByRole('checkbox', {
      name: /Player's Handbook \(2024\)/,
    }) as HTMLInputElement;
    const wowBox = screen.getByRole('checkbox', {
      name: /D&D: World of Warcraft/,
    }) as HTMLInputElement;
    expect(coreBox.checked).toBe(true);
    expect(wowBox.checked).toBe(false);
  });
});

describe('SourcesSection rows', () => {
  it('tags a homebrew book with its short name beside its title', async () => {
    books.counts = new Map([['FCValdasSpire', 3]]);
    setHomebrewSourceNames(
      new Map([['FCValdasSpire', "Valda's Spire of Secrets"]]),
      new Set(['FCValdasSpire']),
      new Map([['FCValdasSpire', 'VSoS']]),
    );
    render(<SourcesSection />);
    const title = await screen.findByText("Valda's Spire of Secrets");
    const row = title.closest('label');
    expect(row?.textContent).toContain('VSoS');
    expect(row?.textContent).not.toContain('FCValdasSpire');
  });
});
