// @vitest-environment jsdom
// A spell's file says its level, and its level says what casting it spends. A
// spell whose file had not arrived read as level 1, so a known cantrip showed
// "L1" and casting it spent a slot. The row now waits for the file, and only a
// spell no file holds is left to the player, marked as unknown.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TypePacksState } from '@/data5e/hooks';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, type EntityRef, newCharacterDoc } from '@/engine/types';
import { forgetPlayPrefs } from '@/lib/playPrefs';
import { heldRollStore } from '@/stores/heldRoll';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as PlayTab } from './PlayTab';

const data = vi.hoisted(() => ({
  /** Whether the spell files have reached the registry. */
  spellsHere: true,
  refreshing: false,
  requested: [] as Array<string | undefined>,
  packs: {} as unknown,
  /** Bumped to draw a mounted tab again with the data as it now is (`changeData`). */
  version: 0,
  listeners: new Set<() => void>(),
}));

/** The test world, with or without the spells a character's file would hold. */
const registry = () => {
  const ctx = makeTestContext();
  if (data.spellsHere) return ctx;
  return {
    get: (type: string, name: string, source?: string) =>
      type === 'spell' ? undefined : ctx.get(type, name, source),
    byType: (type: string) => (type === 'spell' ? [] : ctx.byType(type)),
  };
};

vi.mock('@/data5e/hooks', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => {
    data.listeners.add(listener);
    return () => data.listeners.delete(listener);
  };
  return {
    useRegistry: () => {
      useSyncExternalStore(subscribe, () => data.version);
      return registry();
    },
    useRegistryRefreshing: () => data.refreshing,
    useTypePacks: (type: string | undefined) => {
      data.requested.push(type);
      return data.packs;
    },
  };
});

/** Changes the data under the mounted tab, which draws again with it. */
function changeData(change: () => void) {
  act(() => {
    change();
    data.version += 1;
    for (const listener of data.listeners) listener();
  });
}

const packs = (over: Partial<TypePacksState> = {}): TypePacksState => ({
  status: 'ready',
  error: null,
  offline: false,
  retry: vi.fn(),
  repair: () => undefined,
  ...over,
});

const GUIDANCE: EntityRef = { name: 'Guidance', source: 'TST' };

/** A level-5 sorcerer who knows `known`, with slots to spend. */
function renderCaster(known: EntityRef[], granted: unknown[] = []) {
  const doc = newCharacterDoc('s1', 'Sparks', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 16 };
  doc.classes = [
    {
      ref: { name: 'Sorcerer', source: 'TST' },
      levels: 5,
      hp: ['avg', 'avg', 'avg', 'avg', 'avg'],
    },
  ];
  doc.spellcasting = { 'sorcerer|tst': { known, prepared: known } };
  const sheet = deriveSheet(doc, makeTestContext());
  sheet.grantedSpells = granted as typeof sheet.grantedSpells;
  doc.play.currentHp = sheet.maxHp.value;
  doc.play.hpInitialized = true;

  const updates: Array<(d: CharacterDoc) => void> = [];
  const context = {
    doc,
    sheet,
    update: (recipe: (d: CharacterDoc) => void) => updates.push(recipe),
    loadStatus: 'ready',
    missing: false,
    error: null,
    saveStatus: 'saved',
    retryLoad: () => undefined,
  } as unknown as CharacterSheetState;
  const router = createMemoryRouter([
    {
      path: '/',
      element: <Outlet context={context} />,
      children: [{ index: true, element: <PlayTab /> }],
    },
  ]);
  render(<RouterProvider router={router} />);
  return { updates };
}

beforeEach(() => {
  data.spellsHere = true;
  data.refreshing = false;
  data.requested = [];
  data.packs = packs();
});

afterEach(() => {
  cleanup();
  heldRollStore.setState({ held: null });
  // The spell filter panel's open state, kept per character.
  forgetPlayPrefs('s1');
});

describe('a known spell on the Play tab', () => {
  it('reads as what it is once its file has arrived, asking for nothing', () => {
    renderCaster([GUIDANCE]);
    expect(screen.getByRole('button', { name: 'Cast Guidance' })).toBeTruthy();
    expect(screen.getByText('c')).toBeTruthy();
    expect(data.requested.at(-1)).toBeUndefined();
  });

  it('asks for the spell files and offers no cast until they arrive', () => {
    data.spellsHere = false;
    data.packs = packs({ status: 'loading' });
    renderCaster([GUIDANCE]);
    expect(data.requested.at(-1)).toBe('spell');
    // The name still opens the rules sheet, which reports on the file.
    expect(screen.getByRole('button', { name: 'Guidance' })).toBeTruthy();
    // The bug itself: a cantrip with a level-1 label and a button that spends a slot.
    expect(screen.queryByText('L1')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cast Guidance' })).toBeNull();
  });

  it('keeps waiting while the registry catches up with a finished download', () => {
    data.spellsHere = false;
    data.refreshing = true;
    renderCaster([GUIDANCE]);
    expect(screen.queryByRole('button', { name: 'Cast Guidance' })).toBeNull();
  });

  it('says so when the files cannot arrive, and Retry asks again', () => {
    data.spellsHere = false;
    const failed = packs({ status: 'error', error: 'HTTP 503' });
    data.packs = failed;
    renderCaster([GUIDANCE]);
    expect(screen.getByText("Spell details couldn't be downloaded: HTTP 503")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cast Guidance' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(failed.retry).toHaveBeenCalledOnce();
  });

  it('marks a spell no file holds as unknown, and leaves casting it to the player', () => {
    renderCaster([{ name: 'Forgotten Word', source: 'HB' }]);
    expect(data.requested.at(-1)).toBe('spell');
    expect(screen.getByText('level unknown', { exact: false })).toBeTruthy();
    // Nothing says what level it is, so it casts as level 1, with every way
    // to cast it on show in the roll prompt and theirs to change.
    fireEvent.click(screen.getByRole('button', { name: 'Cast Forgotten Word' }));
    const held = heldRollStore.getState().held;
    expect(held?.picked).toBe('slot-1');
    expect(held?.cast?.groups.map((g) => g.title)).toEqual(['Spell slots', 'Sorcery Points']);
  });
});

describe('a granted spell on the Play tab', () => {
  const AID = { name: 'Aid', source: 'TST', origin: 'Test feat' };

  it('offers no cast until its file arrives', () => {
    data.spellsHere = false;
    data.packs = packs({ status: 'loading' });
    renderCaster([], [AID]);
    expect(data.requested.at(-1)).toBe('spell');
    expect(screen.getByRole('button', { name: 'Aid' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cast Aid' })).toBeNull();
  });

  it('can be cast once it has', () => {
    renderCaster([], [AID]);
    expect(screen.getByRole('button', { name: 'Cast Aid' })).toBeTruthy();
    expect(data.requested.at(-1)).toBeUndefined();
  });
});

describe('the spell filters while the data changes', () => {
  // Seven spells, past six: the card can be filtered by level.
  const seven = ['Guidance', 'Searing Bolt', 'Quick Bolt', 'Daze Mote', 'Aid', 'Flame Strike'].map(
    (name) => ({ name, source: 'TST' }),
  );
  const known = [...seven, { name: 'Forgotten Word', source: 'HB' }];
  const levelOne = () =>
    within(screen.getByRole('group', { name: 'Spells by level' })).getByRole('button', {
      name: 'Level 1',
    });
  const rows = () => document.querySelectorAll('[data-spell-row]').length;
  /** The levels wait in the Filters panel, which stays open once opened. */
  const openFilters = () => fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));

  it('keep a chip on while the spell files settle again', () => {
    renderCaster(known);
    openFilters();
    fireEvent.click(levelOne());
    expect(rows()).toBe(3);

    // A refresh: the rows wait on their files and offer no chips meanwhile.
    changeData(() => {
      data.spellsHere = false;
      data.refreshing = true;
    });
    expect(screen.queryByRole('group', { name: 'Spells by level' })).toBeNull();
    changeData(() => {
      data.spellsHere = true;
      data.refreshing = false;
    });
    expect(levelOne().getAttribute('aria-pressed')).toBe('true');
    expect(rows()).toBe(3);
  });

  it('let a chip that goes take its choice with it', () => {
    renderCaster(known);
    openFilters();
    fireEvent.click(levelOne());
    expect(rows()).toBe(3);

    // The files settled without them: no row says its level, so no chip.
    changeData(() => {
      data.spellsHere = false;
    });
    expect(screen.queryByRole('group', { name: 'Spells by level' })).toBeNull();
    changeData(() => {
      data.spellsHere = true;
    });
    expect(levelOne().getAttribute('aria-pressed')).toBe('false');
    expect(rows()).toBe(7);
  });
});
