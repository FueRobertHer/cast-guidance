// @vitest-environment jsdom
// The Play tab's device preferences: the saving throws strip (one setting for
// every character, off until turned on), each character's folded sections,
// the order its sections are drawn in and whether its spell filter panel is
// open; and reorder mode, which is only ever held in memory.
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collapsedKey,
  collapsedSections,
  DEFAULT_SECTION_ORDER,
  forgetPlayPrefs,
  isReorderMode,
  isShowSaves,
  isSpellFiltersOpen,
  movedSectionOrder,
  type PlaySectionId,
  reorderOpener,
  reorderSpeech,
  resetSectionOrder,
  SHOW_SAVES_KEY,
  sectionOrder,
  sectionOrderKey,
  setReorderMode,
  setSectionCollapsed,
  setSectionOrder,
  setShowSaves,
  setSpellFiltersOpen,
  spellFiltersKey,
  useCollapsedSections,
  useReorderMode,
  useSectionOrder,
  useShowSaves,
  useSpellFiltersOpen,
} from './playPrefs';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // Through the module, so a choice held in memory while storage was blocked
  // does not leak into the next test.
  setShowSaves(false);
  setReorderMode(false);
  forgetPlayPrefs('c1');
  forgetPlayPrefs('c10');
  localStorage.clear();
});

function blockStorage() {
  for (const method of ['getItem', 'setItem', 'removeItem', 'key'] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
  }
}

describe('saving throws on Play', () => {
  it('is off until turned on, and turning it off leaves no key', () => {
    expect(isShowSaves()).toBe(false);
    setShowSaves(true);
    expect(localStorage.getItem(SHOW_SAVES_KEY)).toBe('1');
    expect(isShowSaves()).toBe(true);
    setShowSaves(false);
    expect(localStorage.getItem(SHOW_SAVES_KEY)).toBeNull();
    expect(isShowSaves()).toBe(false);
  });

  it('survives a reload', async () => {
    setShowSaves(true);
    vi.resetModules();
    const fresh = await import('./playPrefs');
    expect(fresh.isShowSaves()).toBe(true);
  });

  it('is kept in memory for this tab when storage refuses it', () => {
    blockStorage();
    expect(isShowSaves()).toBe(false);
    expect(() => setShowSaves(true)).not.toThrow();
    expect(isShowSaves()).toBe(true);
  });

  it('re-renders on a change here and on one from another tab, and not for other keys', () => {
    render(
      createElement(() => createElement('span', { 'data-testid': 'on' }, String(useShowSaves()))),
    );
    const on = () => screen.getByTestId('on').textContent;
    expect(on()).toBe('false');

    act(() => setShowSaves(true));
    expect(on()).toBe('true');

    localStorage.removeItem(SHOW_SAVES_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'someone-else' }));
    });
    expect(on()).toBe('true');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: SHOW_SAVES_KEY }));
    });
    expect(on()).toBe('false');
  });
});

describe('folded Play sections', () => {
  it('are kept per character, sorted, and leave no key once all are open', () => {
    setSectionCollapsed('c1', 'spells', true);
    setSectionCollapsed('c1', 'attacks', true);
    setSectionCollapsed('c1', 'spells', true);
    expect(localStorage.getItem(collapsedKey('c1'))).toBe('["attacks","spells"]');
    expect([...collapsedSections('c1')]).toEqual(['attacks', 'spells']);
    expect(collapsedSections('c10').size).toBe(0);

    setSectionCollapsed('c1', 'attacks', false);
    expect([...collapsedSections('c1')]).toEqual(['spells']);
    setSectionCollapsed('c1', 'spells', false);
    expect(localStorage.getItem(collapsedKey('c1'))).toBeNull();
  });

  it('survive a reload', async () => {
    setSectionCollapsed('c1', 'resources', true);
    vi.resetModules();
    const fresh = await import('./playPrefs');
    expect([...fresh.collapsedSections('c1')]).toEqual(['resources']);
  });

  it('read a hand-edited or broken value as what strings it holds, or nothing', () => {
    localStorage.setItem(collapsedKey('c1'), '["spells", 3, null, "spells", "attacks"]');
    expect([...collapsedSections('c1')]).toEqual(['spells', 'attacks']);
    localStorage.setItem(collapsedKey('c1'), '{"spells":true}');
    expect(collapsedSections('c1').size).toBe(0);
    localStorage.setItem(collapsedKey('c1'), 'not json');
    expect(collapsedSections('c1').size).toBe(0);
    // A fold over a broken value starts again from nothing.
    setSectionCollapsed('c1', 'spells', true);
    expect(localStorage.getItem(collapsedKey('c1'))).toBe('["spells"]');
  });

  it('are kept in memory for this tab when storage refuses them', () => {
    blockStorage();
    expect(() => setSectionCollapsed('c1', 'spells', true)).not.toThrow();
    expect([...collapsedSections('c1')]).toEqual(['spells']);
  });

  it('give way to what another tab stored once storage works again', () => {
    render(
      createElement(() =>
        createElement('span', { 'data-testid': 'n' }, useCollapsedSections('c1').size),
      ),
    );
    blockStorage();
    act(() => setSectionCollapsed('c1', 'spells', true));
    vi.restoreAllMocks();
    // Another tab's write, for this key and then for the whole area.
    localStorage.setItem(collapsedKey('c1'), '["attacks","spells"]');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: collapsedKey('c1') }));
    });
    expect(screen.getByTestId('n').textContent).toBe('2');

    blockStorage();
    act(() => setSectionCollapsed('c1', 'resources', true));
    vi.restoreAllMocks();
    localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(screen.getByTestId('n').textContent).toBe('0');
  });

  it('hand a component the same set until the stored value changes', () => {
    const seen: ReadonlySet<string>[] = [];
    function Probe({ tick }: { tick: number }) {
      seen.push(useCollapsedSections('c1'));
      return createElement('span', { 'data-tick': tick });
    }
    const { rerender } = render(createElement(Probe, { tick: 0 }));
    rerender(createElement(Probe, { tick: 1 }));
    // Another character's change notifies, but this one's value is unchanged.
    act(() => setSectionCollapsed('c10', 'spells', true));
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen).size).toBe(1);

    act(() => setSectionCollapsed('c1', 'spells', true));
    expect([...(seen.at(-1) ?? [])]).toEqual(['spells']);

    localStorage.setItem(collapsedKey('c1'), '["attacks"]');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: collapsedKey('c1') }));
    });
    expect([...(seen.at(-1) ?? [])]).toEqual(['attacks']);
  });
});

describe("a character's spell filter panel", () => {
  it('is closed until opened, per character, and closing it leaves no key', () => {
    expect(isSpellFiltersOpen('c1')).toBe(false);
    setSpellFiltersOpen('c1', true);
    expect(localStorage.getItem(spellFiltersKey('c1'))).toBe('1');
    expect(isSpellFiltersOpen('c1')).toBe(true);
    // Another character's is its own.
    expect(isSpellFiltersOpen('c10')).toBe(false);
    setSpellFiltersOpen('c1', false);
    expect(localStorage.getItem(spellFiltersKey('c1'))).toBeNull();
    expect(isSpellFiltersOpen('c1')).toBe(false);
  });

  it('reads anything but "1" as closed', () => {
    for (const raw of ['true', '0', '', 'open', '["1"]']) {
      localStorage.setItem(spellFiltersKey('c1'), raw);
      expect(isSpellFiltersOpen('c1')).toBe(false);
    }
  });

  it('survives a reload', async () => {
    setSpellFiltersOpen('c1', true);
    vi.resetModules();
    const fresh = await import('./playPrefs');
    expect(fresh.isSpellFiltersOpen('c1')).toBe(true);
  });

  it('is kept in memory for this tab when storage refuses it', () => {
    blockStorage();
    setSpellFiltersOpen('c1', true);
    expect(isSpellFiltersOpen('c1')).toBe(true);
  });

  it('re-renders a component when it opens here or in another tab', () => {
    function Probe() {
      return createElement('span', { 'data-testid': 'o' }, String(useSpellFiltersOpen('c1')));
    }
    render(createElement(Probe));
    expect(screen.getByTestId('o').textContent).toBe('false');
    act(() => setSpellFiltersOpen('c1', true));
    expect(screen.getByTestId('o').textContent).toBe('true');
    localStorage.removeItem(spellFiltersKey('c1'));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: spellFiltersKey('c1') }));
    });
    expect(screen.getByTestId('o').textContent).toBe('false');
  });
});

describe("the order of a character's Play sections", () => {
  const custom: PlaySectionId[] = [
    'spellcasting',
    'attacks',
    'resources',
    'actions',
    'combat-options',
    'granted-spells',
  ];

  it('is the usual order until the player sets one, per character', () => {
    expect(sectionOrder('c1')).toEqual(DEFAULT_SECTION_ORDER);
    setSectionOrder('c1', custom);
    expect(JSON.parse(localStorage.getItem(sectionOrderKey('c1')) ?? 'null')).toEqual(custom);
    expect(sectionOrder('c1')).toEqual(custom);
    expect(sectionOrder('c10')).toEqual(DEFAULT_SECTION_ORDER);
  });

  it('leaves no key once back in the usual order, set or reset', () => {
    setSectionOrder('c1', custom);
    setSectionOrder('c1', DEFAULT_SECTION_ORDER);
    expect(localStorage.getItem(sectionOrderKey('c1'))).toBeNull();
    setSectionOrder('c1', custom);
    resetSectionOrder('c1');
    expect(localStorage.getItem(sectionOrderKey('c1'))).toBeNull();
    expect(sectionOrder('c1')).toEqual(DEFAULT_SECTION_ORDER);
  });

  it('survives a reload', async () => {
    setSectionOrder('c1', custom);
    vi.resetModules();
    const fresh = await import('./playPrefs');
    expect(fresh.sectionOrder('c1')).toEqual(custom);
  });

  it('reads a hand-edited or broken value as every section once, in the order it can use', () => {
    // Unknown ids, a repeat and a non-string dropped; the sections it leaves
    // out follow in their usual order.
    localStorage.setItem(
      sectionOrderKey('c1'),
      '["spellcasting", "spells", 3, "spellcasting", null, "actions"]',
    );
    expect(sectionOrder('c1')).toEqual([
      'spellcasting',
      'actions',
      'resources',
      'attacks',
      'combat-options',
      'granted-spells',
    ]);
    for (const broken of ['{"spellcasting":0}', 'not json', '"attacks"', 'null']) {
      localStorage.setItem(sectionOrderKey('c1'), broken);
      expect(sectionOrder('c1'), broken).toEqual(DEFAULT_SECTION_ORDER);
    }
    // A partial order is kept whole.
    setSectionOrder('c1', ['granted-spells']);
    expect(JSON.parse(localStorage.getItem(sectionOrderKey('c1')) ?? 'null')).toEqual([
      'granted-spells',
      'resources',
      'attacks',
      'actions',
      'combat-options',
      'spellcasting',
    ]);
  });

  it('is kept in memory for this tab when storage refuses it', () => {
    blockStorage();
    expect(() => setSectionOrder('c1', custom)).not.toThrow();
    expect(sectionOrder('c1')).toEqual(custom);
  });

  it('hands a component the same list until the stored value changes, here or in another tab', () => {
    const seen: (readonly PlaySectionId[])[] = [];
    function Probe({ tick }: { tick: number }) {
      seen.push(useSectionOrder('c1'));
      return createElement('span', { 'data-tick': tick });
    }
    const { rerender } = render(createElement(Probe, { tick: 0 }));
    rerender(createElement(Probe, { tick: 1 }));
    act(() => setSectionOrder('c10', custom));
    expect(new Set(seen).size).toBe(1);
    expect(seen.at(-1)).toEqual(DEFAULT_SECTION_ORDER);

    act(() => setSectionOrder('c1', custom));
    expect(seen.at(-1)).toEqual(custom);

    localStorage.setItem(sectionOrderKey('c1'), '["actions"]');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: sectionOrderKey('c1') }));
    });
    expect(seen.at(-1)?.[0]).toBe('actions');
  });
});

describe('a move among the sections drawn', () => {
  it('swaps the section with the drawn one beside it, leaving those not drawn in place', () => {
    // Actions and Keep in mind are not drawn: Spellcasting's neighbour above
    // is Attacks, and the two trade places in the whole order.
    const drawn: PlaySectionId[] = ['resources', 'attacks', 'spellcasting'];
    expect(movedSectionOrder(DEFAULT_SECTION_ORDER, drawn, 'spellcasting', -1)).toEqual([
      'resources',
      'spellcasting',
      'actions',
      'combat-options',
      'attacks',
      'granted-spells',
    ]);
    expect(movedSectionOrder(DEFAULT_SECTION_ORDER, drawn, 'resources', 1)).toEqual([
      'attacks',
      'resources',
      'actions',
      'combat-options',
      'spellcasting',
      'granted-spells',
    ]);
  });

  it('changes nothing at an end, or for a section not drawn', () => {
    const drawn: PlaySectionId[] = ['attacks', 'spellcasting'];
    expect(movedSectionOrder(DEFAULT_SECTION_ORDER, drawn, 'attacks', -1)).toEqual(
      DEFAULT_SECTION_ORDER,
    );
    expect(movedSectionOrder(DEFAULT_SECTION_ORDER, drawn, 'spellcasting', 1)).toEqual(
      DEFAULT_SECTION_ORDER,
    );
    expect(movedSectionOrder(DEFAULT_SECTION_ORDER, drawn, 'actions', 1)).toEqual(
      DEFAULT_SECTION_ORDER,
    );
  });
});

describe('reorder mode', () => {
  it('is off until turned on, keeps where it was turned on from, and lets go of it when off', () => {
    expect(isReorderMode()).toBe(false);
    const opener = document.createElement('button');
    setReorderMode(true, opener);
    expect(isReorderMode()).toBe(true);
    expect(reorderOpener()).toBe(opener);
    setReorderMode(false);
    expect(isReorderMode()).toBe(false);
    expect(reorderOpener()).toBeNull();
  });

  it('is never stored', () => {
    setReorderMode(true);
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('re-renders a component as it comes and goes', () => {
    function Probe() {
      return createElement('span', { 'data-testid': 'on' }, String(useReorderMode()));
    }
    render(createElement(Probe));
    expect(screen.getByTestId('on').textContent).toBe('false');
    act(() => setReorderMode(true));
    expect(screen.getByTestId('on').textContent).toBe('true');
    act(() => setReorderMode(false));
    expect(screen.getByTestId('on').textContent).toBe('false');
  });

  it('says what it changes', () => {
    expect(reorderSpeech(true)).toBe("Move buttons shown on Play's cards");
    expect(reorderSpeech(false)).toBe("Move buttons hidden from Play's cards");
  });
});

describe('forgetting a deleted character', () => {
  it("drops that character's Play keys and no one else's", () => {
    setShowSaves(true);
    setSectionCollapsed('c1', 'spells', true);
    setSpellFiltersOpen('c1', true);
    setSectionOrder('c1', ['spellcasting', 'resources']);
    setSectionCollapsed('c10', 'spells', true);
    setSpellFiltersOpen('c10', true);
    localStorage.setItem('someone-else', 'keep');

    forgetPlayPrefs('c1');

    expect(localStorage.getItem(collapsedKey('c1'))).toBeNull();
    expect(localStorage.getItem(spellFiltersKey('c1'))).toBeNull();
    expect(isSpellFiltersOpen('c10')).toBe(true);
    expect(localStorage.getItem(sectionOrderKey('c1'))).toBeNull();
    expect(localStorage.getItem(collapsedKey('c10'))).toBe('["spells"]');
    expect(localStorage.getItem(SHOW_SAVES_KEY)).toBe('1');
    expect(localStorage.getItem('someone-else')).toBe('keep');
  });

  it('keeps a character whose id holds a colon apart from the one before it', () => {
    setSectionCollapsed('x', 'spells', true);
    setSectionCollapsed('x:y', 'attacks', true);
    forgetPlayPrefs('x');
    expect(collapsedSections('x').size).toBe(0);
    expect([...collapsedSections('x:y')]).toEqual(['attacks']);
    forgetPlayPrefs('x:y');
    expect(collapsedSections('x:y').size).toBe(0);
  });

  it('also drops what this tab held in memory, and never throws', () => {
    // A stored key, so the sweep reaches storage and meets the block.
    setSectionCollapsed('c1', 'attacks', true);
    blockStorage();
    setSectionCollapsed('c1', 'spells', true);
    expect(() => forgetPlayPrefs('c1')).not.toThrow();
    expect(collapsedSections('c1').size).toBe(0);
  });

  it('re-renders a component showing that character', () => {
    setSectionCollapsed('c1', 'spells', true);
    function Probe() {
      return createElement('span', { 'data-testid': 'n' }, useCollapsedSections('c1').size);
    }
    render(createElement(Probe));
    expect(screen.getByTestId('n').textContent).toBe('1');
    act(() => forgetPlayPrefs('c1'));
    expect(screen.getByTestId('n').textContent).toBe('0');
  });
});
