// @vitest-environment jsdom
// A11Y-002: the sheet's small controls (pips, HP and exhaustion steppers, pool
// steppers, death saves, Build's level and ability steppers) get a thumb-sized
// target. jsdom has no layout, so this only checks that each one carries the
// sizing class: a regression guard for someone shrinking one back. The E2E
// check (e2e/a11y/target-size.spec.ts) measures the real boxes.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type DerivedSheet, newCharacterDoc } from '@/engine/types';
import { forgetPlayPrefs, setShowSaves } from '@/lib/playPrefs';
import type { DocUpdater } from '@/stores/characterSession';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import { Component as BuildPage } from '../BuildPage';
import { ConditionStrip } from '../ConditionStrip';
import { ExhaustionStepper } from '../ExhaustionStepper';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as PlayTab } from './PlayTab';
import { Component as StatsTab } from './StatsTab';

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
vi.mock('@/data5e/loader', () => ({ ensureTypePacks: () => Promise.resolve() }));
vi.mock('@/ui/dialogs', () => ({
  askChoice: () => Promise.resolve(null),
  askConfirm: () => Promise.resolve(false),
  askText: () => Promise.resolve(null),
}));

afterEach(() => {
  cleanup();
  setShowSaves(false);
  // The spell filter panel's open state, kept per character.
  forgetPlayPrefs('t1');
});

const PAGES = { play: <PlayTab />, build: <BuildPage />, stats: <StatsTab /> };

/**
 * A level 13 sorcerer: slots draw pips, and 13 sorcery points is past the
 * twelve pips can show, so the pool gets its stepper. `actions` join what the
 * sheet derives. `spells` are ones it knows, `pact` adds three levels of
 * Pactcaster, for its pact slots, and `wand` a Wand of Searing, whose daily
 * spell's row holds its pips.
 */
function render13(
  page: 'play' | 'build' | 'stats',
  hp?: number,
  actions: DerivedSheet['actions'] = [],
  {
    spells = [],
    pact = false,
    wand = false,
  }: { spells?: string[]; pact?: boolean; wand?: boolean } = {},
) {
  const doc = newCharacterDoc('t1', 'Sparks', 't');
  doc.abilities.method = 'manual';
  doc.classes = [
    { ref: { name: 'Sorcerer', source: 'TST' }, levels: 13, hp: Array(13).fill('avg') },
    ...(pact
      ? [{ ref: { name: 'Pactcaster', source: 'TST' }, levels: 3, hp: Array(3).fill('avg') }]
      : []),
  ];
  if (wand) {
    const ref = { name: 'Wand of Searing', source: 'TST' };
    doc.equipment = [{ id: 'w1', ref, qty: 1, equipped: true, attuned: false }];
  }
  if (spells.length > 0) {
    const known = spells.map((name) => ({ name, source: 'TST' }));
    doc.spellcasting = { 'sorcerer|tst': { known, prepared: [] } };
  }
  const sheet = deriveSheet(doc, makeTestContext());
  sheet.actions.push(...actions);
  doc.play.currentHp = hp ?? sheet.maxHp.value;
  doc.play.hpInitialized = true;
  doc.play.conditions = [{ id: 'Exhaustion', level: 1 }];
  const ctx = {
    doc,
    sheet,
    update: () => undefined,
    restore: () => undefined,
    loadStatus: 'ready',
    missing: false,
    error: null,
    saveStatus: 'saved',
    retryLoad: () => undefined,
  } as unknown as CharacterSheetState;
  const router = createMemoryRouter([
    {
      path: '/',
      element: <Outlet context={ctx} />,
      children: [{ index: true, element: PAGES[page] }],
    },
  ]);
  render(<RouterProvider router={router} />);
}

/** Buttons named like `pattern`, with whether each one is at least 44px tall. */
function sized(pattern: RegExp) {
  return screen.getAllByRole('button', { name: pattern }).map((b) => {
    const classes = b.className.split(' ');
    return {
      name: b.getAttribute('aria-label') ?? '',
      // h-11 is the 44px ±1 HP pair (play/styles.ts STEP); h-12, 48px, is as big.
      big: ['tap', 'h-11', 'h-12'].some((c) => classes.includes(c)),
    };
  });
}

describe('touch targets (A11Y-002)', () => {
  it('sizes every Play stepper, pip and slot for a thumb', () => {
    render13('play');
    const rows = sized(/^(Damage|Heal) \d|slot \d|^(Spend|Restore) \d/);
    // Every kind is present, so a renamed control cannot drop out unnoticed.
    // (Exhaustion's stepper moved to the condition strip's sheets: below.)
    const names = rows.map((r) => r.name).join('\n');
    for (const kind of [/Damage 5/, /Heal 5/, /Restore 5/, /Spend 1/, /Level 1 slot 1/]) {
      expect(names).toMatch(kind);
    }
    expect(rows.filter((r) => !r.big)).toEqual([]);
  });

  it("sizes a point pool's number, which opens its exact amount, for a thumb", () => {
    render13('play');
    const number = screen.getByRole('button', { name: /^13 \/ 13 .+ left$/ });
    expect(number.className.split(' ')).toContain('tap');
  });

  it("sizes a granted spell's own pips for a thumb", () => {
    render13('play', undefined, [], { wand: true });
    const rows = sized(/^Searing Bolt use \d+$/);
    expect(rows).toHaveLength(1);
    expect(rows.filter((r) => !r.big)).toEqual([]);
  });

  it("sizes the spell card's compact grid pips, pact slots among them, for a thumb", () => {
    render13('play', undefined, [], { pact: true });
    const rows = sized(/^(Level \d|Pact) slot \d+$/);
    const names = rows.map((r) => r.name).join('\n');
    for (const kind of [/Pact slot 2/, /Level 1 slot 4/, /Level 7 slot 1/]) {
      expect(names).toMatch(kind);
    }
    // Pactcaster 3's two pact slots, drawn once though it is the second class.
    expect(rows.filter((r) => r.name.startsWith('Pact slot'))).toHaveLength(2);
    expect(rows.filter((r) => !r.big)).toEqual([]);
  });

  it("sizes the spell card's filter chips for a thumb, past six spells", () => {
    // Seven spells, one no file holds: past six, the card can be searched and filtered.
    const spells = ['Guidance', 'Searing Bolt', 'Quick Bolt', 'Daze Mote', 'Aid', 'Flame Strike'];
    render13('play', undefined, [], { spells: [...spells, 'Unwritten Hymn'] });
    expect(screen.getByRole('searchbox', { name: 'Search spells' })).toBeTruthy();
    // Filters opens the levels; it and Clear take a thumb too.
    const filters = screen.getByRole('button', { name: /^Filters/ });
    expect(filters.className.split(' ')).toEqual(
      expect.arrayContaining(['min-h-tap', 'min-w-tap']),
    );
    fireEvent.click(filters);
    fireEvent.click(screen.getByRole('button', { name: 'Bonus' }));
    const clear = screen.getByRole('button', { name: 'Clear' });
    expect(clear.className.split(' ')).toEqual(expect.arrayContaining(['min-h-tap', 'min-w-tap']));
    const groups = ['Spells by casting time', 'Spells by level'].map((name) =>
      within(screen.getByRole('group', { name })).getAllByRole('button'),
    );
    expect(
      groups.map((chips) => chips.map((c) => c.getAttribute('aria-label') ?? c.textContent)),
    ).toEqual([
      ['Action', 'Bonus'],
      ['Cantrips', 'Level 1', 'Level 2', 'Level 5'],
    ]);
    for (const chip of groups.flat()) expect(chip.className.split(' ')).toContain('min-h-tap');
  });

  it("sizes each Play card's fold button for a thumb", () => {
    render13('play');
    const folds = [...document.querySelectorAll<HTMLButtonElement>('h2 > button[aria-expanded]')];
    // Every card the level 13 sorcerer has, so a card that loses its fold is noticed.
    expect(folds.map((b) => b.textContent)).toEqual([
      'Resources',
      'Attacks',
      'Sorcerer spellcasting',
    ]);
    for (const b of folds) expect(b.className.split(' ')).toContain('min-h-tap');
  });

  it('sizes the condition strip and the exhaustion stepper for a thumb', () => {
    const doc = newCharacterDoc('t1', 'Sparks', 't');
    doc.play.conditions = [{ id: 'Poisoned' }, { id: 'Exhaustion', level: 2 }];
    const none = (() => undefined) as unknown as DocUpdater;
    render(
      <>
        <ConditionStrip doc={doc} sheet={null} update={none} tab="" />
        <ExhaustionStepper
          level={2}
          edition="2024"
          onSet={() => undefined}
          onDeath={() => undefined}
        />
      </>,
    );
    const rows = sized(/^Remove |exhaustion$/);
    expect(rows.map((r) => r.name)).toEqual([
      'Remove Poisoned',
      'Remove Exhaustion',
      'Decrease exhaustion',
      'Increase exhaustion',
    ]);
    expect(rows.filter((r) => !r.big)).toEqual([]);
    // A chip's name and the add chip are as wide as their words, and 44px tall.
    for (const name of ['Poisoned', 'Exhausted 2', 'Add an effect']) {
      expect(screen.getByRole('button', { name }).className.split(' ')).toContain('min-h-tap');
    }
  });

  it("sizes the Actions card's casting-time chips for a thumb", () => {
    const economies = ['action', 'bonus', 'reaction', 'none', 'action'] as const;
    render13(
      'play',
      undefined,
      economies.map((economy, i) => ({ label: `Move ${i}`, economy, origin: 'Test feature' })),
    );
    const chips = within(screen.getByRole('group', { name: 'Casting time' })).getAllByRole(
      'button',
    );
    expect(chips.map((c) => c.textContent)).toEqual(['Action', 'Bonus', 'Reaction', 'Free']);
    for (const chip of chips) expect(chip.className.split(' ')).toContain('min-h-tap');
  });

  it('sizes the rule chips in each rest sheet for a thumb', async () => {
    render13('play');
    fireEvent.click(screen.getByRole('button', { name: 'Long rest' }));
    const sheet = await screen.findByRole('dialog', { name: 'Long rest' });
    const chips = within(sheet).getAllByRole('button', { name: /· Change$/ });
    expect(chips.map((c) => c.textContent)).toEqual([
      'Short 1 hour, long 8 hours· Change',
      'Long rest HP: all of it· Change',
    ]);
    for (const chip of chips) expect(chip.className.split(' ')).toContain('min-h-tap');
  });

  it('sizes the death saves for a thumb, at 0 HP', () => {
    render13('play', 0);
    const rows = sized(/^Death save (success|fail) \d$/);
    expect(rows).toHaveLength(6);
    expect(rows.filter((r) => !r.big)).toEqual([]);
  });

  it('sizes the Build level and ability steppers for a thumb', () => {
    render13('build');
    const rows = sized(/^Remove a .* level$|^(Decrease|Increase) [A-Z]{3}$/);
    expect(rows.map((r) => r.name)).toEqual(
      expect.arrayContaining(['Remove a Sorcerer level', 'Decrease STR', 'Increase CHA']),
    );
    expect(rows.filter((r) => !r.big)).toEqual([]);
  });

  // The strip is off by default, so it is turned on here to be measured.
  it('sizes the saves strip on Play and its Hide for a thumb', () => {
    setShowSaves(true);
    render13('play');
    const strip = screen.getByRole('heading', { name: 'Saving throws' }).closest('section');
    const buttons = within(strip as HTMLElement).getAllByRole('button');
    expect(buttons.map((b) => b.textContent?.slice(0, 4))).toEqual([
      'Hide',
      'STR ',
      'DEX ',
      'CON ',
      'INT ',
      'WIS ',
      'CHA ',
    ]);
    const [hide, ...chips] = buttons;
    expect(hide?.className.split(' ')).toContain('tap');
    for (const chip of chips) expect(chip.className.split(' ')).toContain('min-h-tap');
  });

  it("sizes Stats' Show on Play for a thumb", () => {
    render13('stats');
    const box = screen.getByRole('checkbox', { name: 'Show on Play' });
    // The label is the target: a tap anywhere on it ticks the box.
    expect(box.closest('label')?.className.split(' ')).toContain('tap');
  });

  it('sizes the Stats ability score buttons for a thumb (A11Y-003)', () => {
    render13('stats');
    const rows = sized(/^[A-Z]{3} score \d+.*: breakdown$/);
    expect(rows).toHaveLength(6);
    expect(rows.filter((r) => !r.big)).toEqual([]);
  });
});
