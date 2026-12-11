// @vitest-environment jsdom
// ARCH-14: the build page runs the character-building commands it shares with
// the creator. The words it records for them, in history and on its undo
// line, are pinned here for short scripted runs of edits, so that sharing the
// commands changes none of them. The creator's words are pinned beside its
// own tests (CreatorPage.wording.test.tsx); where the two pages word a change
// apart, each keeps its own.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useMemo, useSyncExternalStore } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, type EngineContext, newCharacterDoc } from '@/engine/types';
import { rollLogStore } from '@/stores/rollLog';
import { useAppTableRules } from '@/stores/tableRules';
import { makeTestContext } from '../../../tests-fixtures/testWorld';
import { Component as BuildPage } from './BuildPage';
import type { CharacterSheetState } from './useCharacterSheet';

vi.mock('@/data5e/hooks', () => ({
  useRegistryRefreshing: () => false,
  useTypePacks: () => ({ status: 'ready', error: null, offline: false, retry: () => undefined }),
  useRegistry: () => world(),
}));
vi.mock('@/data5e/loader', () => ({ ensureTypePacks: () => Promise.resolve() }));

const dialogs = vi.hoisted(() => ({ askConfirm: vi.fn<() => Promise<boolean>>() }));
vi.mock('@/ui/dialogs', () => ({
  askConfirm: dialogs.askConfirm,
  askText: () => Promise.resolve(null),
  askChoice: () => Promise.resolve(null),
}));

/**
 * A subrace whose name does not carry its species's, with a pick of its own:
 * the creator names it "Near Dragonborn", this page "Near".
 */
const NEAR = {
  name: 'Near',
  source: 'TST',
  raceName: 'Dragonborn',
  raceSource: 'TST',
  skillProficiencies: [{ choose: { from: ['arcana', 'history'], count: 1 } }],
};

let built: ReturnType<typeof buildWorld> | undefined;
/**
 * The shared test world with the subrace above in it, built once, so that
 * the page's memos keyed on the registry hold across renders.
 */
function world() {
  built ??= buildWorld();
  return built;
}

function buildWorld() {
  const base = makeTestContext();
  return {
    get: (type: string, name: string, source?: string) =>
      type === 'subrace' && name.toLowerCase() === 'near'
        ? NEAR
        : base.get(type as never, name, source),
    byType: (type: string) =>
      type === 'subrace' ? [NEAR, ...base.byType('subrace')] : base.byType(type as never),
  };
}

afterEach(() => {
  cleanup();
  dialogs.askConfirm.mockReset();
  rollLogStore.getState().clear();
  vi.restoreAllMocks();
});

function renderBuild(build?: (doc: CharacterDoc) => void) {
  const doc = newCharacterDoc('b1', 'Hero', 't');
  doc.hpMethod = 'rolled';
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  doc.race = { name: 'Dragonborn', source: 'TST' };
  doc.subrace = { name: 'Near', source: 'TST' };
  doc.background = { name: 'Scholar', source: 'TST' };
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] }];
  doc.choices = {
    'subrace:near|tst:skill:0': ['arcana'],
    'background:scholar|tst:skill:0': ['arcana', 'history'],
  };
  // A Mage's spell list, so that removing a Mage clears something.
  doc.spellcasting = { 'mage|tst': { known: [{ name: 'Guidance', source: 'TST' }], prepared: [] } };
  build?.(doc);

  // A stand-in for the session store, as BuildPage.test.tsx has one.
  let current = doc;
  const listeners = new Set<() => void>();
  const set = (next: CharacterDoc) => {
    current = next;
    for (const l of listeners) l();
  };
  const update = vi.fn((recipe: (d: CharacterDoc) => void, _label?: unknown) => {
    const d = structuredClone(current);
    recipe(d);
    set(d);
  });
  const restore = vi.fn((snapshot: CharacterDoc, _label?: string) =>
    set(structuredClone(snapshot)),
  );
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  function Shell() {
    const live = useSyncExternalStore(subscribe, () => current);
    const rules = useAppTableRules();
    const sheet = useMemo(
      () => deriveSheet(live, { ...world(), rules } as unknown as EngineContext),
      [live, rules],
    );
    const ctx = { doc: live, sheet, update, restore } as unknown as CharacterSheetState;
    return <Outlet context={ctx} />;
  }
  const router = createMemoryRouter([
    { path: '/', element: <Shell />, children: [{ index: true, element: <BuildPage /> }] },
  ]);
  render(<RouterProvider router={router} />);
  return { update, restore };
}

// `hidden: true` throughout: it skips the visibility check, which on a page
// this size is most of what a role query costs.
const button = (name: string) => screen.getByRole('button', { name, hidden: true });
const undoButton = () => screen.queryByRole('button', { name: /^Undo: /, hidden: true });
/** The card of a pick already made, which a tap clears. */
const picked = (name: string) => {
  const card = screen
    .getAllByRole('button', { name, hidden: true })
    .find((b) => b.getAttribute('aria-pressed') === 'true');
  if (card === undefined) throw new Error(`${name} is not picked`);
  return card;
};

/**
 * The page, and a log of what each step of a script recorded: history labels
 * (none means history words the change from the diff), rolls, the undo line
 * and the label an undo records.
 */
function script(build?: (doc: CharacterDoc) => void) {
  const { update, restore } = renderBuild(build);
  const said: string[] = [];
  const seen = { updates: 0, restores: 0, rolls: 0, line: '' };
  const step = (what: string) => {
    const lines: string[] = [];
    for (const [, label] of update.mock.calls.slice(seen.updates)) {
      lines.push(`history: ${label === undefined ? '(from the diff)' : String(label)}`);
    }
    for (const [, label] of restore.mock.calls.slice(seen.restores)) {
      lines.push(`undo records: ${String(label)}`);
    }
    const rolls = rollLogStore.getState().rolls;
    for (const r of rolls.slice(0, rolls.length - seen.rolls).reverse()) {
      lines.push(`roll: ${r.label}`);
    }
    const line = undoButton()?.parentElement?.firstElementChild?.textContent ?? '';
    if (line !== seen.line && line !== '') lines.push(`undo line: ${line}`);
    seen.updates = update.mock.calls.length;
    seen.restores = restore.mock.calls.length;
    seen.rolls = rolls.length;
    seen.line = line;
    said.push(`${what}: ${lines.join(' | ')}`);
  };
  const undo = () => {
    const offered = undoButton();
    if (offered === null) throw new Error('no undo offered');
    fireEvent.click(offered);
  };
  /** Wait for an edit that lands after a confirm. */
  const edited = () =>
    waitFor(() => expect(update.mock.calls.length).toBeGreaterThan(seen.updates));
  return { said, step, undo, edited };
}

/** Every die comes up 6. */
function sixes() {
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
    if (buf instanceof Uint32Array) buf[0] = 5;
    return buf;
  });
}

// One short script per test: on a loaded machine with coverage on, the page's
// renders are slow enough that a long one runs past the test timeout.

it('records the same history words for a rename', () => {
  const { said, step } = script();

  fireEvent.change(screen.getByRole('textbox', { name: 'Name', hidden: true }), {
    target: { value: 'Hero Two' },
  });
  step('rename');

  expect(said).toEqual(['rename: history: (from the diff)']);
});

it('records the same history and roll words for a level up', () => {
  sixes();
  const { said, step } = script();

  fireEvent.click(button('Level up'));
  step('level up');

  expect(said).toEqual([
    'level up: history: (from the diff) | roll: Warrior level 4 hit points (d10)',
  ]);
});

it('records the same history and undo words for a level down', () => {
  // The last level was rolled, so taking it off clears the roll.
  const { said, step, undo } = script((doc) => {
    doc.classes[0]?.hp.splice(2, 1, 6);
  });

  fireEvent.click(button('Remove a Warrior level'));
  step('level down');
  undo();
  step('undo');

  expect(said).toEqual([
    'level down: history: (from the diff) | undo line: Warrior level 3 → 2 · rolled 6 HP for that level cleared',
    'undo: undo records: Undo: Warrior level 3 → 2',
  ]);
});

it('records the same history and undo words for subclass edits', () => {
  const { said, step } = script();

  fireEvent.click(button('Path of Tests'));
  step('first subclass');
  fireEvent.click(button('Spell Knight'));
  step('other subclass');

  expect(said).toEqual([
    'first subclass: history: (from the diff) | undo line: Warrior subclass: none → Path of Tests',
    'other subclass: history: (from the diff) | undo line: Warrior subclass: Path of Tests → Spell Knight',
  ]);
});

it('records the same history words for adding a class', () => {
  const { said, step } = script();

  fireEvent.click(button('Mage'));
  step('add a class');

  expect(said).toEqual(['add a class: history: (from the diff)']);
});

it('records the same history and undo words for removing a class', async () => {
  const { said, step, undo, edited } = script((doc) => {
    doc.classes.push({ ref: { name: 'Mage', source: 'TST' }, levels: 1, hp: ['avg'] });
  });

  dialogs.askConfirm.mockResolvedValueOnce(true);
  await act(async () => {
    fireEvent.click(button('Remove Mage'));
  });
  await edited();
  step('remove a class');
  undo();
  step('undo');

  expect(said).toEqual([
    'remove a class: history: Removed Mage | undo line: Removed Mage · its spell list (1 known) cleared',
    'undo: undo records: Undo: Removed Mage',
  ]);
});

it('records the same history and undo words for clearing the subrace', () => {
  const { said, step, undo } = script();

  fireEvent.click(picked('Near'));
  step('clear subrace');
  undo();
  step('undo');

  expect(said).toEqual([
    'clear subrace: history: (from the diff) | undo line: Subrace: Near → none · 1 Near pick cleared',
    'undo: undo records: Undo: Subrace: Near → none',
  ]);
});

it('records the same history and undo words for another subrace', () => {
  const { said, step, undo } = script();

  // The subrace's card, below the species picker's own Dragonborn (Blue).
  const [, blue] = screen.getAllByRole('button', { name: 'Dragonborn (Blue)', hidden: true });
  if (blue === undefined) throw new Error('no Dragonborn (Blue) subrace card');
  fireEvent.click(blue);
  step('other subrace');
  undo();
  step('undo');

  expect(said).toEqual([
    'other subrace: history: (from the diff) | undo line: Subrace: Near → Dragonborn (Blue) · 1 Near pick cleared',
    'undo: undo records: Undo: Subrace: Near → Dragonborn (Blue)',
  ]);
});

it('records the same history and undo words for species and background edits', () => {
  const { said, step } = script();

  fireEvent.click(button('Testfolk'));
  step('other species');
  fireEvent.click(button('Linguist'));
  step('other background');

  expect(said).toEqual([
    'other species: history: (from the diff) | undo line: Species: Dragonborn → Testfolk · 1 pick cleared',
    'other background: history: (from the diff) | undo line: Background: Scholar → Linguist · 2 Scholar picks cleared',
  ]);
});

it('records the same history and undo words for the ability score presets', () => {
  sixes();
  const { said, step, undo } = script();

  fireEvent.click(button('Standard array'));
  step('standard array');
  fireEvent.click(button('Roll 4d6'));
  step('roll scores');
  undo();
  step('undo');

  expect(said).toEqual([
    'standard array: history: Applied standard array | undo line: Applied standard array · was 14/12/14/10/10/10',
    'roll scores: history: Rolled ability scores | undo line: Rolled ability scores: 18/18/18/18/18/18 · was 15/14/13/12/10/8',
    'undo: undo records: Undo: Rolled ability scores: 18/18/18/18/18/18',
  ]);
});
