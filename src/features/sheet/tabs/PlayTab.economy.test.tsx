// @vitest-environment jsdom
// D1 (Play tab redesign, PR 4): the turn-economy marks on This turn and on the
// Actions card, and the casting-time chips the card gains past four actions.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type ActionEconomy, type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as PlayTab } from './PlayTab';

vi.mock('@/data5e/hooks', () => ({
  useRegistry: () => makeTestContext(),
  useRegistryRefreshing: () => false,
  useTypePacks: () => ({
    status: 'ready',
    error: null,
    offline: false,
    retry: () => undefined,
    repair: () => undefined,
  }),
}));
vi.mock('@/ui/dialogs', () => ({
  askChoice: () => Promise.resolve(null),
  askConfirm: () => Promise.resolve(false),
  askText: () => Promise.resolve(null),
}));

afterEach(cleanup);

type SheetAction = NonNullable<CharacterSheetState['sheet']>['actions'][number];

/** Each action by its name and economy, from a feature with no rules text. */
const action = (label: string, economy: ActionEconomy) =>
  ({ label, economy, origin: 'Test feature' }) as SheetAction;

/**
 * A level 3 Warrior's Play tab (or another class's) with these actions added
 * to what it derives; `actions` can be swapped and the tab drawn again,
 * keeping its state.
 */
function renderActions(
  first: SheetAction[],
  {
    name = 'Warrior',
    levels = 3,
    extra = [] as NonNullable<CharacterSheetState['sheet']>['extraActions'],
  } = {},
) {
  const doc = newCharacterDoc('p1', 'Hero', 't');
  doc.abilities.method = 'manual';
  doc.classes = [{ ref: { name, source: 'TST' }, levels, hp: Array(levels).fill('avg') }];
  doc.play.hpInitialized = true;
  doc.play.currentHp = 10;
  let actions = first;
  let current: CharacterDoc = doc;
  const ctxValue = () => {
    const sheet = deriveSheet(current, makeTestContext());
    sheet.actions.push(...actions);
    sheet.extraActions.push(...extra);
    return {
      doc: current,
      sheet,
      update: (recipe: (d: CharacterDoc) => void) => {
        const d = structuredClone(current);
        recipe(d);
        current = d;
      },
      loadStatus: 'ready',
      missing: false,
      error: null,
      saveStatus: 'saved',
      retryLoad: () => undefined,
    } as unknown as CharacterSheetState;
  };
  // One router, whose outlet hands on a new context when told to, so the
  // Actions card stays mounted and keeps its chips across a change.
  let value = ctxValue();
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  function Host() {
    return <Outlet context={useSyncExternalStore(subscribe, () => value)} />;
  }
  const router = createMemoryRouter([
    { path: '/', element: <Host />, children: [{ index: true, element: <PlayTab /> }] },
  ]);
  render(<RouterProvider router={router} />);
  return {
    setActions: (next: SheetAction[]) => {
      actions = next;
      act(() => {
        value = ctxValue();
        for (const l of listeners) l();
      });
    },
  };
}

/** An action's row, found by its name. */
const row = (name: string) => screen.getByText(name);
/** The names of the action rows on the card, in order. */
const rowNames = () => {
  // The card's body: what its fold button opens.
  const fold = screen.getByRole('button', { name: 'Actions', expanded: true });
  const card = document.getElementById(fold.getAttribute('aria-controls') ?? '');
  if (card === null) throw new Error('no Actions card');
  return [...card.querySelectorAll(':scope > div:last-child > span > span:first-child')].map(
    (r) => r.firstChild?.textContent,
  );
};

const FIVE = [
  action('Strike', 'action'),
  action('Dash Step', 'bonus'),
  action('Parry', 'reaction'),
  action('Stunning Strike', 'none'),
  action('Shove', 'action'),
];

describe('This turn marks (DS-001 TurnTracker)', () => {
  it('shows the Hexagon, Triangle and Diamond above Action, Bonus action and Reaction', () => {
    renderActions([]);
    const icon = (name: string) =>
      [...(screen.getByRole('button', { name }).querySelector('svg')?.classList ?? [])].find((c) =>
        c.startsWith('lucide-'),
      );
    expect(icon('Action')).toBe('lucide-hexagon');
    expect(icon('Bonus action')).toBe('lucide-triangle');
    expect(icon('Reaction')).toBe('lucide-diamond');
    // Each mark on its own hidden line, above the name.
    for (const name of ['Action', 'Bonus action', 'Reaction']) {
      const line = screen.getByRole('button', { name }).firstElementChild;
      expect(line?.getAttribute('aria-hidden')).toBe('true');
      expect(line?.childElementCount).toBe(1);
      expect(line?.nextElementSibling?.textContent).toBe(name);
    }
    // The words still say it: the marks add nothing to read.
    expect(screen.getByRole('button', { name: 'Bonus action' }).textContent).toBe(
      'Bonus actionReady',
    );
  });
});

describe("This turn's tiles for an effect's extra slots (Haste)", () => {
  it('carries the mark of the slot each is one more of, above its name', () => {
    renderActions([], {
      extra: [
        { label: 'Haste action', note: 'Attack, Dash', origin: 'Haste', economy: 'action' },
        { label: 'Ember bonus action', origin: 'Ember', economy: 'bonus' },
        { label: 'Ember reaction', origin: 'Ember', economy: 'reaction' },
      ],
    });
    const marks: Array<[string, string]> = [
      ['Haste action', 'lucide-hexagon'],
      ['Ember bonus action', 'lucide-triangle'],
      ['Ember reaction', 'lucide-diamond'],
    ];
    for (const [label, icon] of marks) {
      const tile = screen.getByText(label).closest('button');
      const line = tile?.firstElementChild;
      expect(line?.getAttribute('aria-hidden')).toBe('true');
      const svg = line?.querySelector('svg');
      expect(svg?.classList.contains(icon)).toBe(true);
      // Only an action's Hexagon is turned flat-top.
      expect(svg?.classList.contains('rotate-90')).toBe(icon === 'lucide-hexagon');
      expect(line?.nextElementSibling?.textContent).toBe(label);
    }
    // The mark is hidden, so each tile keeps its name: its label, then its
    // note (run together here, as jsdom joins inline spans).
    expect(screen.getByRole('button', { name: 'Haste actionAttack, Dash' })).toBe(
      screen.getByText('Haste action').closest('button'),
    );
  });
});

describe('Actions card marks (DS-001 Iconography)', () => {
  it('trails each name with its mark, named for its economy', () => {
    renderActions(FIVE.slice(0, 4));
    expect(within(row('Strike')).getByRole('img', { name: 'Action' })).toBeTruthy();
    expect(within(row('Dash Step')).getByRole('img', { name: 'Bonus action' })).toBeTruthy();
    expect(within(row('Parry')).getByRole('img', { name: 'Reaction' })).toBeTruthy();
    expect(within(row('Stunning Strike')).getByRole('img', { name: 'Free' })).toBeTruthy();
    // After the name, and outside its controls, so Use keeps its name.
    const mark = within(row('Parry')).getByRole('img');
    expect(row('Parry').firstChild?.textContent).toBe('Parry');
    expect(mark.closest('button')).toBeNull();
    expect(screen.getByRole('button', { name: 'Use Parry' })).toBeTruthy();
  });

  it("keeps a name's rules button named for the action alone, the mark after it", () => {
    // The test world's Monk has Stunning Strike, a rider with rules text.
    renderActions([], { name: 'Monk', levels: 5 });
    const rules = screen.getByRole('button', { name: 'Stunning Strike' });
    const mark = screen.getByRole('img', { name: 'Free' });
    expect(rules.contains(mark)).toBe(false);
    expect(rules.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Actions card casting-time chips (DS-001 FilterChips)', () => {
  const group = () => screen.getByRole('group', { name: 'Casting time' });
  /** A chip, in the group only: This turn has a Reaction button too. */
  const chip = (name: string, pressed: boolean) =>
    within(group()).getByRole('button', { name, pressed });
  const chips = () =>
    within(group())
      .getAllByRole('button')
      .map((b) => b.textContent);

  it('is not there at four actions or fewer', () => {
    renderActions(FIVE.slice(0, 4));
    expect(screen.queryByRole('group', { name: 'Casting time' })).toBeNull();
  });

  it('is not there when every action takes the same', () => {
    renderActions(['A', 'B', 'C', 'D', 'E'].map((n) => action(n, 'bonus')));
    expect(screen.queryByRole('group', { name: 'Casting time' })).toBeNull();
  });

  it('offers a chip for each economy an action takes, in turn order', () => {
    renderActions([action('Parry', 'reaction'), ...FIVE.filter((a) => a.economy !== 'reaction')]);
    expect(chips()).toEqual(['Action', 'Bonus', 'Reaction', 'Free']);
    // Each chip carries its economy's mark, Action's Hexagon too.
    const marks = within(group())
      .getAllByRole('button')
      .map((b) =>
        [...(b.querySelector('svg')?.classList ?? [])].find((c) => c.startsWith('lucide-')),
      );
    expect(marks).toEqual([
      'lucide-hexagon',
      'lucide-triangle',
      'lucide-diamond',
      'lucide-chevrons-right',
    ]);
    cleanup();
    renderActions(FIVE.filter((a) => a.economy !== 'none').concat(action('Kick', 'bonus')));
    expect(chips()).toEqual(['Action', 'Bonus', 'Reaction']);
  });

  it('narrows to the chips that are on, widens with each one more, and is whole with none', () => {
    renderActions(FIVE);
    expect(rowNames()).toEqual(['Strike', 'Dash Step', 'Parry', 'Stunning Strike', 'Shove']);
    fireEvent.click(chip('Bonus', false));
    expect(rowNames()).toEqual(['Dash Step']);
    fireEvent.click(chip('Free', false));
    expect(rowNames()).toEqual(['Dash Step', 'Stunning Strike']);
    fireEvent.click(chip('Bonus', true));
    fireEvent.click(chip('Free', true));
    expect(rowNames()).toEqual(['Strike', 'Dash Step', 'Parry', 'Stunning Strike', 'Shove']);
  });

  it('never hides the list behind a chip that is no longer offered', () => {
    const view = renderActions(FIVE);
    fireEvent.click(chip('Reaction', false));
    expect(rowNames()).toEqual(['Parry']);
    // The reaction goes: its chip goes too, and the list is whole again.
    view.setActions(FIVE.filter((a) => a.economy !== 'reaction').concat(action('Kick', 'bonus')));
    expect(chips()).toEqual(['Action', 'Bonus', 'Free']);
    expect(rowNames()).toEqual(['Strike', 'Dash Step', 'Stunning Strike', 'Shove', 'Kick']);
    // Down to four, the chips go and so does any filter.
    fireEvent.click(chip('Free', false));
    view.setActions(FIVE.slice(0, 4));
    expect(screen.queryByRole('group', { name: 'Casting time' })).toBeNull();
    expect(rowNames()).toEqual(['Strike', 'Dash Step', 'Parry', 'Stunning Strike']);
    // Back to five, the chips come back off: the filter does not turn itself on.
    view.setActions(FIVE);
    expect(within(group()).queryAllByRole('button', { pressed: true })).toEqual([]);
    expect(rowNames()).toEqual(['Strike', 'Dash Step', 'Parry', 'Stunning Strike', 'Shove']);
  });

  it('still says which slot a shared name spends while the other is filtered away', () => {
    renderActions([
      action('Summon', 'action'),
      action('Summon', 'bonus'),
      ...FIVE.filter((a) => a.economy !== 'action'),
    ]);
    fireEvent.click(chip('Bonus', false));
    expect(screen.getByRole('button', { name: 'Use Summon, bonus action' })).toBeTruthy();
  });
});
