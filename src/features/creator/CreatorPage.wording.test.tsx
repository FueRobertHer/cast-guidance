// @vitest-environment jsdom
// ARCH-14: the creator runs the character-building commands it shares with
// the build page. The words its undo line says for them are pinned here for
// one scripted run of edits, so that sharing the commands changes none of
// them. The draft keeps no history, so the undo line is all it records. The
// build page's words are pinned beside its own tests
// (BuildPage.wording.test.tsx); where the two pages word a change apart, each
// keeps its own.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { newCharacterDoc } from '@/engine/types';
import { makeTestContext } from '../../../tests-fixtures/testWorld';

vi.mock('@/data5e/hooks', () => ({
  useRegistryRefreshing: () => false,
  useRegistry: () => world(),
  useTypePacks: () => ({ status: 'ready', error: null, offline: false, retry: () => undefined }),
  useRegistryState: () => ({ registry: world(), status: 'ready', error: null, retry: () => {} }),
}));
vi.mock('@/data5e/loader', () => ({ ensureTypePacks: () => Promise.resolve() }));
vi.mock('@/db/characterRepo', () => ({ characterRepo: { create: () => Promise.reject() } }));
vi.mock('@/ui/dialogs', () => ({
  askConfirm: () => Promise.resolve(true),
  askText: () => Promise.resolve(null),
  askChoice: () => Promise.resolve(null),
}));

import { Component as CreatorPage } from './CreatorPage';
import { writeDraft } from './draft';
import { wizardState } from './steps';

/**
 * A subrace whose name does not carry its species's, with a pick of its own:
 * the creator names it "Near Dragonborn", the build page "Near".
 */
const NEAR = {
  name: 'Near',
  source: 'TST',
  raceName: 'Dragonborn',
  raceSource: 'TST',
  skillProficiencies: [{ choose: { from: ['arcana', 'history'], count: 1 } }],
};

/** The shared test world with the subrace above in it, one per test as the app keeps one. */
let current: ReturnType<typeof makeWorld> | undefined;
function makeWorld() {
  const base = makeTestContext();
  return {
    ...base,
    get: (type: string, name: string, source?: string) =>
      type === 'subrace' && name.toLowerCase() === 'near'
        ? NEAR
        : base.get(type as never, name, source),
    byType: (type: string) =>
      type === 'subrace' ? [NEAR, ...base.byType('subrace')] : base.byType(type as never),
  };
}
function world() {
  current ??= makeWorld();
  return current;
}

// jsdom has no scrollIntoView, which a pick calls to bring itself into view.
Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  current = undefined;
});

function renderCreator(step: string) {
  const doc = newCharacterDoc('hero-1', 'Aria', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 12, dex: 16, con: 14, int: 10, wis: 15, cha: 8 };
  doc.race = { name: 'Dragonborn', source: 'TST' };
  doc.subrace = { name: 'Near', source: 'TST' };
  doc.background = { name: 'Scholar', source: 'TST' };
  doc.classes = [
    {
      ref: { name: 'Warrior', source: 'TST' },
      levels: 3,
      hp: ['avg', 'avg', 7],
      subclass: { name: 'Path of Tests', source: 'TST' },
    },
  ];
  doc.choices = {
    'subrace:near|tst:skill:0': ['arcana'],
    'background:scholar|tst:skill:0': ['arcana', 'history'],
  };
  writeDraft({ doc, bundleChoices: {}, slotPicks: {} });
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Roster</p> },
      { path: '/create', element: <CreatorPage /> },
    ],
    {
      initialEntries: [
        '/',
        { pathname: '/create', search: `?step=${step}`, state: wizardState(1) },
      ],
      initialIndex: 1,
    },
  );
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  /** Go to another step without the step buttons (which can grant a kit). */
  return { goto: (to: string) => act(() => router.navigate(`/create?step=${to}`)) };
}

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
/** Tap a card in a pick list, opening the list first where it is folded to its pick. */
const choose = (noun: string, name: string) => {
  if (screen.queryByRole('button', { name: `Change ${noun}` }) !== null) tap(`Change ${noun}`);
  tap(name);
};

/** What the undo line says: an offer, what was undone, or nothing. */
function undoLine(): string {
  const undo = screen.queryByRole('button', { name: /^Undo: / });
  if (undo !== null) return `offers ${undo.parentElement?.firstElementChild?.textContent ?? ''}`;
  return screen.getByRole('status').textContent || 'nothing';
}

/** A script's log of what the undo line said after each step. */
function script(step: string) {
  const { goto } = renderCreator(step);
  const said: string[] = [];
  return {
    goto,
    said,
    step: (what: string) => said.push(`${what}: ${undoLine()}`),
    undo: () => tap(/^Undo: /),
  };
}

it('says the same undo words for class and level edits', () => {
  const { said, step, undo } = script('class');

  tap('Increase level');
  step('level up');
  tap('Decrease level');
  step('level down at the average');
  tap('Decrease level');
  step('level down a rolled level');
  undo();
  step('undo');
  choose('subclass', 'Spell Knight');
  step('other subclass');
  choose('class', 'Mage');
  step('other class');

  expect(said).toEqual([
    'level up: nothing',
    'level down at the average: nothing',
    'level down a rolled level: offers Warrior level 3 → 2 · rolled 7 HP for that level cleared',
    'undo: Undone: Warrior level 3 → 2',
    'other subclass: offers Subclass: Path of Tests → Spell Knight',
    'other class: offers Class: Warrior → Mage · subclass Spell Knight cleared',
  ]);
});

it('says the same undo words for species and subrace edits', () => {
  const { said, step, undo } = script('species');

  choose('subrace', 'Near');
  step('clear subrace');
  undo();
  step('undo');
  choose('subrace', 'Dragonborn (Blue)');
  step('other subrace');
  undo();
  step('undo');
  choose('species', 'Testfolk');
  step('other species');

  expect(said).toEqual([
    'clear subrace: offers Subrace: Near Dragonborn → none · 1 Near Dragonborn pick cleared',
    'undo: Undone: Subrace: Near Dragonborn → none',
    'other subrace: offers Subrace: Near Dragonborn → Dragonborn (Blue) · 1 Near Dragonborn pick cleared',
    'undo: Undone: Subrace: Near Dragonborn → Dragonborn (Blue)',
    'other species: offers Species: Dragonborn → Testfolk · 1 pick cleared',
  ]);
});

it('says the same undo words for background and ability score edits', async () => {
  const { goto, said, step, undo } = script('background');

  choose('background', 'Linguist');
  step('other background');

  await goto('abilities');
  tap('Point buy');
  step('point buy');
  tap('Standard array');
  step('standard array method');
  tap(/^Place 15 down to 8 in order/);
  step('array in order');
  undo();
  step('undo');

  expect(said).toEqual([
    'other background: offers Background: Scholar → Linguist · 2 Scholar picks cleared',
    'point buy: offers Point buy: every score back to 8 · was 12/16/14/10/15/8',
    'standard array method: nothing',
    'array in order: offers Placed the standard array in order · was 8/8/8/8/8/8',
    'undo: Undone: Placed the standard array in order',
  ]);
});
