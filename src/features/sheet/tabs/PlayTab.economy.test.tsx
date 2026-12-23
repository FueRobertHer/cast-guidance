// @vitest-environment jsdom
// Play D1 (Play tab redesign, PR 4): the turn-economy marks on This turn and on the
// Actions card, and the casting-time chips the card gains past four actions.
// Round 2, PR 15: the marks fill while their slot is ready and go hollow once
// used, and lead a spell row in a rail of their own.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import {
  type ActionEconomy,
  type CharacterDoc,
  type EngineContext,
  newCharacterDoc,
} from '@/engine/types';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as PlayTab } from './PlayTab';

/**
 * Spells the test world lacks, one for each casting time a spell row's rail
 * shows: a reaction and a cast longer than a turn (the world has an action,
 * Searing Bolt, and a bonus action, Quick Bolt).
 */
const RAIL_SPELLS = vi.hoisted(() => [
  {
    name: 'Snap Ward',
    source: 'TST',
    level: 1,
    school: 'A',
    time: [{ number: 1, unit: 'reaction', condition: 'when you are hit' }],
    entries: ['A ward snaps into place.'],
  },
  {
    name: 'Slow Ward',
    source: 'TST',
    level: 1,
    school: 'A',
    time: [{ number: 1, unit: 'minute' }],
    entries: ['A ward settles over you.'],
  },
]);

/** The test world with RAIL_SPELLS among its spells. */
function world(): EngineContext {
  const base = makeTestContext();
  return {
    get: (type, name, source) =>
      base.get(type, name, source) ??
      (type === 'spell'
        ? RAIL_SPELLS.find(
            (s) =>
              s.name.toLowerCase() === name.toLowerCase() &&
              (source === undefined || s.source.toLowerCase() === source.toLowerCase()),
          )
        : undefined),
    byType: (type) =>
      type === 'spell' ? [...base.byType(type), ...RAIL_SPELLS] : base.byType(type),
  };
}

vi.mock('@/data5e/hooks', () => ({
  useRegistry: () => world(),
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
 * keeping its state. `spells` are the class's known spells, `turn` what
 * this turn has used: a press here changes the doc but draws nothing again.
 */
function renderActions(
  first: SheetAction[],
  {
    name = 'Warrior',
    levels = 3,
    extra = [] as NonNullable<CharacterSheetState['sheet']>['extraActions'],
    spells = [] as string[],
    turn = undefined as CharacterDoc['play']['turn'],
  } = {},
) {
  const doc = newCharacterDoc('p1', 'Hero', 't');
  doc.abilities.method = 'manual';
  doc.classes = [{ ref: { name, source: 'TST' }, levels, hp: Array(levels).fill('avg') }];
  doc.play.hpInitialized = true;
  doc.play.currentHp = 10;
  if (turn !== undefined) doc.play.turn = turn;
  if (spells.length > 0) {
    const known = spells.map((n) => ({ name: n, source: 'TST' }));
    doc.spellcasting = { [`${name.toLowerCase()}|tst`]: { known, prepared: [] } };
  }
  let actions = first;
  let current: CharacterDoc = doc;
  const ctxValue = () => {
    const sheet = deriveSheet(current, world());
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

/** The line an action's name and mark share, found by its name. */
const row = (name: string) => {
  const line = screen.getByText(name).closest('div');
  if (line === null) throw new Error(`no action ${name}`);
  return line;
};
/** The names of the action rows on the card, in order. */
const rowNames = () => {
  // The card's body: what its fold button opens.
  const fold = screen.getByRole('button', { name: 'Actions', expanded: true });
  const card = document.getElementById(fold.getAttribute('aria-controls') ?? '');
  if (card === null) throw new Error('no Actions card');
  return [
    ...card.querySelectorAll(':scope > div:last-child > div > div:first-child > div:first-child'),
  ].map((r) => r.firstChild?.textContent);
};

const FIVE = [
  action('Strike', 'action'),
  action('Dash Step', 'bonus'),
  action('Parry', 'reaction'),
  action('Stunning Strike', 'none'),
  action('Shove', 'action'),
];

/** A mark's economy and whether it is filled, from its svg. */
function markOf(el: Element | null | undefined) {
  const svg = el?.querySelector('svg[data-economy]');
  if (svg === null || svg === undefined) throw new Error('no mark');
  return {
    economy: svg.getAttribute('data-economy'),
    filled: [...svg.querySelectorAll('path')].some(
      (p) => p.getAttribute('fill') === 'currentColor',
    ),
    plus: svg.querySelectorAll('path').length > 1,
    size: svg.getAttribute('width'),
  };
}

describe('This turn marks (DS-001 TurnTracker)', () => {
  it('shows the hexagon, triangle and diamond above Action, Bonus action and Reaction', () => {
    renderActions([]);
    const tile = (name: string) => screen.getByRole('button', { name });
    expect(markOf(tile('Action')).economy).toBe('action');
    expect(markOf(tile('Bonus action')).economy).toBe('bonus');
    expect(markOf(tile('Reaction')).economy).toBe('reaction');
    // Each mark on its own hidden line, above the name, at 18px.
    for (const name of ['Action', 'Bonus action', 'Reaction']) {
      const line = tile(name).firstElementChild;
      expect(line?.getAttribute('aria-hidden')).toBe('true');
      expect(line?.childElementCount).toBe(1);
      expect(line?.nextElementSibling?.textContent).toBe(name);
      expect(markOf(line).size).toBe('18');
    }
    // No word says the state: the name is all there is to read.
    expect(tile('Bonus action').textContent).toBe('Bonus action');
  });

  it('fills a mark while its slot is ready and leaves it hollow once used', () => {
    renderActions([], { turn: { action: true, bonus: false, reaction: true } });
    const filled = (name: string, pressed: boolean) =>
      markOf(screen.getByRole('button', { name, pressed })).filled;
    expect(filled('Action', true)).toBe(false);
    expect(filled('Bonus action', false)).toBe(true);
    expect(filled('Reaction', true)).toBe(false);
    // Used, a mark turns ink-muted with its tile; ready, it is the tile's ink.
    const line = (name: string) => screen.getByRole('button', { name }).firstElementChild;
    expect(line('Action')?.className).not.toMatch(/text-/);
    expect(screen.getByRole('button', { name: 'Action' }).className).toContain('text-ink-muted');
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
      ['Haste action', 'action'],
      ['Ember bonus action', 'bonus'],
      ['Ember reaction', 'reaction'],
    ];
    for (const [label, economy] of marks) {
      const tile = screen.getByText(label).closest('button');
      const line = tile?.firstElementChild;
      expect(line?.getAttribute('aria-hidden')).toBe('true');
      // Ready: filled, with the plus that says it is one more of that slot.
      expect(markOf(line)).toEqual({ economy, filled: true, plus: true, size: '18' });
      expect(line?.nextElementSibling?.textContent).toBe(label);
    }
    // The mark is hidden, so each tile keeps its name: its label, then its
    // note (run together here, as jsdom joins inline spans).
    expect(screen.getByRole('button', { name: 'Haste actionAttack, Dash' })).toBe(
      screen.getByText('Haste action').closest('button'),
    );
  });

  it('keeps its name and its note once used, its mark hollow, and says nothing with no note', () => {
    renderActions([], {
      extra: [
        { label: 'Haste action', note: 'Attack, Dash', origin: 'Haste', economy: 'action' },
        { label: 'Ember bonus action', origin: 'Ember', economy: 'bonus' },
      ],
      turn: { action: false, bonus: false, reaction: false, extra: ['Haste action'] },
    });
    // Used, the same name: the note stays, and no word replaces it.
    const used = screen.getByRole('button', { name: 'Haste actionAttack, Dash', pressed: true });
    expect(markOf(used)).toEqual({ economy: 'action', filled: false, plus: true, size: '18' });
    expect(used.firstElementChild?.className).not.toContain('text-heal');
    // Ready, heal green; with no note, its label alone.
    const ember = screen.getByRole('button', { name: 'Ember bonus action', pressed: false });
    expect(ember.textContent).toBe('Ember bonus action');
    expect(ember.firstElementChild?.className.split(' ')).toContain('text-heal');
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

describe("a spell row's mark rail (round 2, PR 15)", () => {
  const SPELLS = ['Searing Bolt', 'Quick Bolt', 'Snap Ward', 'Slow Ward'];
  /** A spell's row on the spell card, by its name. */
  const spellRow = (name: string) => {
    const r = screen.getByRole('button', { name }).closest<HTMLElement>('[data-spell-row]');
    if (r === null) throw new Error(`no spell row for ${name}`);
    return r;
  };
  const rail = (name: string) => spellRow(name).querySelector('[data-mark-rail]');

  it('leads the name with its mark, filled, named for its economy', () => {
    renderActions([], { name: 'Sorcerer', levels: 3, spells: SPELLS });
    const marks: Array<[string, string, string]> = [
      ['Searing Bolt', 'Action', 'text-ink-muted'],
      ['Quick Bolt', 'Bonus action', 'text-ink'],
      ['Snap Ward', 'Reaction', 'text-ink'],
    ];
    for (const [spell, economy, colour] of marks) {
      const mark = within(spellRow(spell)).getByRole('img', { name: economy });
      const name = screen.getByRole('button', { name: spell });
      // Before the name button, in the rail, and outside the name's controls.
      expect(name.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
      expect(rail(spell)?.contains(mark)).toBe(true);
      expect(mark.closest('button')).toBeNull();
      expect(markOf(mark).filled).toBe(true);
      expect(mark.className.split(' ')).toContain(colour);
      // One mark a row: none trails the name as well.
      expect(within(spellRow(spell)).getAllByRole('img', { name: economy })).toHaveLength(1);
    }
  });

  it('leaves the rail empty for a cast longer than a turn, its time after the name', () => {
    renderActions([], { name: 'Sorcerer', levels: 3, spells: SPELLS });
    expect(rail('Slow Ward')?.childElementCount).toBe(0);
    const time = within(spellRow('Slow Ward')).getByText('1 min');
    const name = screen.getByRole('button', { name: 'Slow Ward' });
    expect(name.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The rail holds its place, so the name lines up with the others.
    expect(rail('Slow Ward')?.className.split(' ')).toEqual(
      expect.arrayContaining(['w-[16px]', 'shrink-0']),
    );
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
    // Each chip carries its economy's mark, Action's hexagon too, hollow:
    // on a chip it only names the economy.
    const marks = within(group())
      .getAllByRole('button')
      .map((b) => markOf(b));
    expect(marks.map((m) => m.economy)).toEqual(['action', 'bonus', 'reaction', 'none']);
    expect(marks.map((m) => m.filled)).toEqual([false, false, false, false]);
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
