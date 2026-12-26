// @vitest-environment jsdom
// FIX-003: the HP damage/heal controls apply an exact, deterministic amount and
// roll exactly one concentration save per gesture. (The old single/double-tap
// combo double-fired: a "double-tap −5" applied −6 and rolled up to three saves.)
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, HIT_DIE_COST, newCharacterDoc, SLOT_COST } from '@/engine/types';
import { setQuickRoll } from '@/lib/quickRoll';
import { getAnnouncerState, resetAnnouncer } from '@/stores/announcer';
import { castLevelStore } from '@/stores/castLevels';
import { heldRollStore, pickHeldTile, rollHeld } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { namelessControls } from '../../../../tests-fixtures/a11y';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { HP_SETTLE_MS, Component as PlayTab } from './PlayTab';

// The sheet reads spell text through the registry: without one, every granted
// spell renders as a bare Cast button, which is the one path a limited grant
// usually does NOT take. The synthetic world stands in for the compendium.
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

// Bottom-sheet dialogs are mounted by AppShell, which this router does not
// render. Casting asks nothing of them: its ways to cast wait in the roll
// prompt, read here from the store it draws from.
const dialogs = vi.hoisted(() => ({
  askChoice: vi.fn<() => Promise<string | null>>(),
}));
vi.mock('@/ui/dialogs', () => ({
  askChoice: dialogs.askChoice,
  askConfirm: () => Promise.resolve(false),
  askText: () => Promise.resolve(null),
}));

/** The cast waiting in the roll prompt. */
const waiting = () => {
  const cast = heldRollStore.getState().held?.cast;
  if (cast === undefined) throw new Error('No cast is waiting in the roll prompt');
  return cast;
};
/** Its tiles, each by its accessible name. */
const tiles = () => waiting().groups.flatMap((g) => g.tiles.map((t) => t.aria));
/** The tile it is on. */
const picked = () => heldRollStore.getState().held?.picked;
/** Casts it, as Roll does: on tile `id` when given, else on the one it is on. */
const castOn = (id?: string) => {
  if (id !== undefined) act(() => pickHeldTile(id));
  act(() => rollHeld());
};

afterEach(() => {
  cleanup();
  setQuickRoll(false);
  rollLogStore.getState().clear();
  heldRollStore.setState({ held: null });
  castLevelStore.setState({ levels: {} });
  dialogs.askChoice.mockReset();
});

/** Render the Play tab for a level-3 Warrior at full HP; returns a live doc getter. */
function renderPlay(mutate?: (doc: CharacterDoc) => void, build?: (doc: CharacterDoc) => void) {
  const doc = newCharacterDoc('p1', 'Hero', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] }];
  // "build" changes what the sheet is derived FROM (equipment, classes);
  // "mutate" changes play state afterwards, which derivation does not read.
  build?.(doc);
  const sheet = deriveSheet(doc, makeTestContext());
  doc.play.currentHp = sheet.maxHp.value;
  doc.play.hpInitialized = true;
  mutate?.(doc);

  let current = doc;
  const update = (recipe: (d: CharacterDoc) => void) => {
    const d = structuredClone(current);
    recipe(d);
    current = d;
  };
  const ctxValue = {
    doc,
    sheet,
    update,
    loadStatus: 'ready',
    missing: false,
    error: null,
    saveStatus: 'saved',
    retryLoad: () => undefined,
  } as unknown as CharacterSheetState;

  const router = createMemoryRouter([
    {
      path: '/',
      element: <Outlet context={ctxValue} />,
      children: [{ index: true, element: <PlayTab /> }],
    },
  ]);
  render(<RouterProvider router={router} />);
  return { start: sheet.maxHp.value, sheet, getDoc: () => current };
}

describe('PlayTab HP controls (FIX-003)', () => {
  it('applies an exact amount per click (−5 is −5, not −6)', () => {
    const { start, getDoc } = renderPlay();
    fireEvent.click(screen.getByLabelText('Damage 5 hit points'));
    expect(getDoc().play.currentHp).toBe(start - 5);
    fireEvent.click(screen.getByLabelText('Damage 1 hit point'));
    expect(getDoc().play.currentHp).toBe(start - 6);
    fireEvent.click(screen.getByLabelText('Heal 5 hit points'));
    expect(getDoc().play.currentHp).toBe(start - 1);
  });

  const concentrationSaves = () =>
    rollLogStore.getState().rolls.filter((r) => /Concentration save/.test(r.label ?? ''));

  it('asks exactly one concentration save for a single damage gesture', () => {
    const { getDoc } = renderPlay((d) => {
      d.play.concentratingOn = { label: 'Bless' };
    });
    rollLogStore.getState().clear();
    fireEvent.click(screen.getByLabelText('Damage 5 hit points'));
    // It waits in the roll prompt; Roll lands the one save.
    expect(heldRollStore.getState().held?.ask?.label).toBe('Concentration save (DC 10)');
    expect(concentrationSaves()).toHaveLength(0);
    act(() => rollHeld());
    expect(concentrationSaves()).toHaveLength(1);
    // Concentration is still held (nothing dropped it to 0) unless the save failed.
    expect(getDoc().play.currentHp).toBeGreaterThan(0);
  });

  it('rolls exactly one at once for a single damage gesture under Quick Roll', () => {
    setQuickRoll(true);
    renderPlay((d) => {
      d.play.concentratingOn = { label: 'Bless' };
    });
    rollLogStore.getState().clear();
    fireEvent.click(screen.getByLabelText('Damage 5 hit points'));
    expect(heldRollStore.getState().held).toBeNull();
    expect(concentrationSaves()).toHaveLength(1);
  });
});

/** A wand granting searing bolt once a day, equipped. */
const withWand = (doc: CharacterDoc) => {
  doc.equipment = [
    {
      id: 'w1',
      ref: { name: 'Wand of Searing', source: 'TST' },
      qty: 1,
      equipped: true,
      attuned: false,
    },
  ];
};

describe('PlayTab limited granted spells', () => {
  it('spends a use when the spell is cast from its roll chip', () => {
    const { sheet, getDoc } = renderPlay(undefined, withWand);
    const grant = sheet.grantedSpells.find((g) => g.name === 'searing bolt');
    expect(grant?.usage).toBe('1/day');
    expect(screen.getByText('1 of 1 per day')).toBeTruthy();

    const key = grant?.resourceKey ?? '';
    // The chip opens the prompt on the wand's use, and Roll casts.
    fireEvent.click(screen.getByRole('button', { name: 'Cast · 2d6' }));
    expect(picked()).toBe(`uses-${key}`);
    expect(getDoc().play.resources).toEqual([]);
    castOn();

    expect(getDoc().play.resources).toContainEqual({ key, used: 1 });
    // Casting also marks the action it took, as any other cast does.
    expect(getDoc().play.turn?.action).toBe(true);
  });

  it('will not cast a grant with no uses left, from the chip or anywhere else', () => {
    // Most limited spells have dice and so cast from a chip rather than the
    // Cast button; a guard on the button alone would leave the limit unenforced.
    const { sheet, getDoc } = renderPlay((doc) => {
      const key = sheet_key(doc);
      doc.play.resources = [{ key, used: 1 }];
    }, withWand);
    expect(screen.getByText('0 of 1 per day')).toBeTruthy();

    const chip = screen.getByRole('button', { name: '2d6' });
    fireEvent.click(chip);
    fireEvent.click(chip);

    // The dice still rolled (rolling is always allowed), but nothing was spent
    // and no part of the turn was consumed.
    expect(rollLogStore.getState().rolls.length).toBeGreaterThan(0);
    expect(getDoc().play.resources).toEqual([{ key: sheet_key(getDoc()), used: 1 }]);
    expect(getDoc().play.turn?.action).not.toBe(true);
    expect(sheet.grantedSpells).toHaveLength(1);
  });
});

/** The resource key the engine gives the wand's grant, read from a derived sheet. */
function sheet_key(doc: CharacterDoc): string {
  const derived = deriveSheet(doc, makeTestContext());
  return derived.grantedSpells.find((g) => g.name === 'searing bolt')?.resourceKey ?? '';
}

/**
 * A level-5 sorcerer who knows one scaling level-1 spell, with slots [4,3,2] and
 * a five-point Font of Magic pool: the shipped non-slot cast source.
 */
function renderSorcerer(mutate?: (doc: CharacterDoc) => void, build?: (doc: CharacterDoc) => void) {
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
  const bolt = { name: 'Searing Bolt', source: 'TST' };
  doc.spellcasting = { 'sorcerer|tst': { known: [bolt], prepared: [bolt] } };
  // "build" changes what the sheet is derived FROM; "mutate" changes play state.
  build?.(doc);
  const sheet = deriveSheet(doc, makeTestContext());
  doc.play.currentHp = sheet.maxHp.value;
  doc.play.hpInitialized = true;
  mutate?.(doc);

  let current = doc;
  const update = (recipe: (d: CharacterDoc) => void) => {
    const d = structuredClone(current);
    recipe(d);
    current = d;
    rerender();
  };
  const ctxValue = () =>
    ({
      doc: current,
      sheet: deriveSheet(current, makeTestContext()),
      update,
      loadStatus: 'ready',
      missing: false,
      error: null,
      saveStatus: 'saved',
      retryLoad: () => undefined,
    }) as unknown as CharacterSheetState;
  const routes = () => [
    {
      path: '/',
      element: <Outlet context={ctxValue()} />,
      children: [{ index: true, element: <PlayTab /> }],
    },
  ];
  const view = render(<RouterProvider router={createMemoryRouter(routes())} />);
  // The doc lives outside React here, so a save has to be pushed back in for the
  // tab to re-read it, exactly as the real character session does.
  const rerender = () => view.rerender(<RouterProvider router={createMemoryRouter(routes())} />);
  /** Change what the sheet is derived from, leaving play state alone. */
  const rebuild = (recipe: (d: CharacterDoc) => void) => update(recipe);
  return { sheet, rebuild, getDoc: () => current };
}

describe('PlayTab ways to cast (GAME-001)', () => {
  const chip = () => screen.getByTitle('Searing Bolt fire damage');

  it('offers every slot level and every pool conversion, not just the lowest slot', () => {
    renderSorcerer();
    fireEvent.click(chip());
    expect(tiles()).toEqual([
      '1st level slot, 4 left',
      '2nd level slot, 3 left',
      '3rd level slot, 2 left',
      '1st level slot from Sorcery Points, 2 points',
      '2nd level slot from Sorcery Points, 3 points',
      '3rd level slot from Sorcery Points, 5 points',
      '4th level slot from Sorcery Points, 6 points, cannot pay now',
      '5th level slot from Sorcery Points, 7 points, cannot pay now',
    ]);
    expect(picked()).toBe('slot-1');
    // Each name starts with the words its tile shows, and holds the rest (WCAG 2.5.3).
    for (const t of waiting().groups.flatMap((g) => g.tiles)) {
      expect(t.aria.startsWith(`${t.head} `)).toBe(true);
      expect(t.aria).toContain(t.sub);
    }
  });

  it('says the dice of the tile picked before anything is rolled', () => {
    renderSorcerer();
    fireEvent.click(chip());
    expect(waiting().line('slot-1')).toBe('1st level: 2d6');
    expect(waiting().line('slot-3')).toBe('3rd level: 4d6');
    // Picking casts nothing: Roll does.
    act(() => pickHeldTile('slot-3'));
    expect(picked()).toBe('slot-3');
    expect(rollLogStore.getState().rolls).toEqual([]);
  });

  it('spends the slot picked on the roll, and starts on the lowest again after', () => {
    const { getDoc } = renderSorcerer();
    fireEvent.click(chip());
    castOn('slot-3');

    expect(rollLogStore.getState().rolls.map((r) => r.expr)).toEqual(['4d6']);
    expect(getDoc().play.slotsSpent[2]).toBe(1); // the level 3 slot
    expect(getDoc().play.slotsSpent[0]).toBe(0); // level 1 untouched
    // The pick was about that cast: the next one starts from the lowest slot.
    fireEvent.click(chip());
    expect(picked()).toBe('slot-1');
  });

  it('casts from the point pool when that is the pick, spending points and a Bonus Action', () => {
    const { getDoc } = renderSorcerer();
    fireEvent.click(chip());
    castOn('pool-sorcery-points-2');

    expect(rollLogStore.getState().rolls.map((r) => r.expr)).toEqual(['3d6']);
    expect(getDoc().play.resources).toContainEqual({ key: 'sorcery-points', used: 3 });
    expect(getDoc().play.slotsSpent.every((n) => n === 0)).toBe(true);
    expect(getDoc().play.turn?.action).toBe(true); // the spell
    expect(getDoc().play.turn?.bonus).toBe(true); // converting the points
  });

  it('reaches for the pool rather than a slotless cast once the slots are gone', () => {
    const { getDoc } = renderSorcerer((doc) => {
      doc.play.slotsSpent = [4, 3, 2, 0, 0, 0, 0, 0, 0];
    });
    // No slots left, but two points buy a level 1 slot: the prompt starts
    // there instead of on a cast that spends nothing.
    fireEvent.click(chip());
    expect(picked()).toBe('pool-sorcery-points-1');
    castOn();
    expect(getDoc().play.resources).toContainEqual({ key: 'sorcery-points', used: 2 });
  });

  it('drops a pick that can no longer pay, and will not take it back', async () => {
    const { getDoc } = renderSorcerer((doc) => {
      doc.play.slotsSpent = [0, 0, 1, 0, 0, 0, 0, 0, 0]; // one level 3 slot left
    });
    fireEvent.click(chip());
    act(() => pickHeldTile('slot-3'));

    // That last level 3 slot goes elsewhere (the slot pips) while the cast waits.
    fireEvent.click(screen.getByLabelText('Level 3 slot 2'));
    await waitFor(() => expect(picked()).toBe('slot-1'));
    expect(tiles()).toContain('3rd level slot, 0 left, cannot pay now');
    act(() => pickHeldTile('slot-3'));
    expect(picked()).toBe('slot-1');

    castOn();
    expect(getDoc().play.slotsSpent[0]).toBe(1); // fell back to level 1
    expect(getDoc().play.slotsSpent[2]).toBe(2); // not over-spent
  });

  it('keeps the pick while it can pay, with the counts the sheet shows now', async () => {
    const { getDoc } = renderSorcerer();
    fireEvent.click(chip());
    act(() => pickHeldTile('slot-3'));

    // A pip spends up to itself: the first spends one.
    fireEvent.click(screen.getByLabelText('Level 1 slot 1'));
    await waitFor(() => expect(tiles()).toContain('1st level slot, 3 left'));
    expect(picked()).toBe('slot-3');
    castOn();
    expect(getDoc().play.slotsSpent.slice(0, 3)).toEqual([1, 0, 1]);
  });

  it('moves a cast nobody chose a tile for off the pool when a slot comes back', async () => {
    const { getDoc } = renderSorcerer((doc) => {
      doc.play.slotsSpent = [4, 3, 2, 0, 0, 0, 0, 0, 0];
    });
    fireEvent.click(chip());
    expect(picked()).toBe('pool-sorcery-points-1');

    // A level 1 slot comes back (the slot pips) while the cast waits.
    fireEvent.click(screen.getByLabelText('Level 1 slot 4'));
    await waitFor(() => expect(picked()).toBe('slot-1'));
    castOn();
    expect(getDoc().play.slotsSpent[0]).toBe(4);
    expect(getDoc().play.resources.some((r) => r.key === 'sorcery-points')).toBe(false);
    expect(getDoc().play.turn?.bonus).not.toBe(true);
  });

  it('lets the cast go when its row leaves the screen', () => {
    renderSorcerer();
    fireEvent.click(chip());
    expect(heldRollStore.getState().held).not.toBeNull();
    cleanup();
    expect(heldRollStore.getState().held).toBeNull();
  });
});

describe('PlayTab cast notes (GAME-001)', () => {
  it('says what a lone conversion spends before anything is spent', () => {
    // Two points buys a level 1 slot and nothing else. The chip opens the
    // prompt rather than emptying the pool and taking a Bonus Action unsaid.
    const { getDoc } = renderSorcerer((doc) => {
      doc.play.slotsSpent = [4, 3, 2, 0, 0, 0, 0, 0, 0];
      doc.play.resources = [{ key: 'sorcery-points', used: 3 }];
    });
    fireEvent.click(screen.getByTitle('Searing Bolt fire damage'));
    expect(picked()).toBe('pool-sorcery-points-1');
    expect(waiting().note(picked() ?? null)).toBe(
      'Spends 2 Sorcery Points and a Bonus Action to convert.',
    );
    expect(getDoc().play.resources).toEqual([{ key: 'sorcery-points', used: 3 }]);
  });

  it('warns when converting wants the Bonus Action the spell already wants', () => {
    renderSorcerer(undefined, (doc) => {
      doc.spellcasting = {
        'sorcerer|tst': { known: [{ name: 'Quick Bolt', source: 'TST' }], prepared: [] },
      };
    });
    fireEvent.click(screen.getByTitle('Quick Bolt fire damage'));
    expect(waiting().note('pool-sorcery-points-2')).toBe(
      "Spends 3 Sorcery Points and a Bonus Action to convert, on top of the spell's own.",
    );
  });

  it('says a 2024 conversion the Sorcerer is too low to create, and still casts it', () => {
    // GAME-008: 2024 "Create Spell Slot" needs Sorcerer 9 for a 5th-level slot.
    // Seven points buy one at Sorcerer 7, so it is offered, with the level said.
    const { getDoc } = renderSorcerer(undefined, (doc) => {
      doc.rulesVersion = '2024';
      const c = doc.classes[0];
      if (c !== undefined) {
        c.levels = 7;
        c.hp = Array(7).fill('avg');
      }
    });
    fireEvent.click(screen.getByTitle('Searing Bolt fire damage'));
    expect(waiting().note('pool-sorcery-points-5')).toBe(
      'Spends 7 Sorcery Points and a Bonus Action to convert. 2024: needs Sorcerer 9.',
    );
    // Only the tile that needs more says so.
    const notes = waiting()
      .groups.flatMap((g) => g.tiles)
      .map((t) => waiting().note(t.id));
    expect(notes.filter((n) => n.includes('needs'))).toHaveLength(1);

    castOn('pool-sorcery-points-5');
    expect(rollLogStore.getState().rolls.map((r) => r.expr)).toEqual(['6d6']);
    expect(getDoc().play.resources).toContainEqual({ key: 'sorcery-points', used: 7 });
  });
});

describe('PlayTab always-prepared grants (GAME-001)', () => {
  /** Warrior 3 / Path of Tests, whose subclass always-prepares bless at level 1. */
  const withPreparedGrant = (doc: CharacterDoc) => {
    doc.classes = [
      {
        ref: { name: 'Warrior', source: 'TST' },
        subclass: { name: 'Path of Tests', source: 'TST' },
        levels: 3,
        hp: ['avg', 'avg', 'avg'],
      },
      ...doc.classes,
    ];
  };

  it('offers the same tiles on a grant cast from class slots, and spends the pick', () => {
    const { sheet, getDoc } = renderSorcerer(undefined, withPreparedGrant);
    expect(sheet.grantedSpells.some((g) => g.name === 'bless' && g.usage === 'prepared')).toBe(
      true,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cast Bless' }));
    expect(tiles().slice(0, 3)).toEqual([
      '1st level slot, 4 left',
      '2nd level slot, 3 left',
      '3rd level slot, 2 left',
    ]);
    castOn('slot-2');
    expect(getDoc().play.slotsSpent[1]).toBe(1);
    expect(getDoc().play.slotsSpent[0]).toBe(0);
  });
});

describe('PlayTab limited always-prepared grants', () => {
  const withSigil = (doc: CharacterDoc) => {
    doc.feats = [{ ref: { name: 'Mote Sigil', source: 'TST' }, instanceId: 'i1' }];
  };
  const keyOf = (sheet: { grantedSpells: Array<{ resourceKey?: string }> }) =>
    sheet.grantedSpells.find((g) => g.resourceKey !== undefined)?.resourceKey ?? '';

  it('gives a non-caster its free use and nothing past it', () => {
    const { sheet, getDoc } = renderPlay(undefined, withSigil);
    expect(sheet.grantedSpells).toHaveLength(1);
    expect(screen.queryByTitle('Always prepared')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cast Daze Mote' }));
    expect(tiles()).toEqual(['1st level, Mote Sigil, 1 left']);
    castOn();
    expect(getDoc().play.resources).toContainEqual({ key: keyOf(sheet), used: 1 });
  });

  it('will not cast for a non-caster once the free use is spent', () => {
    renderPlay((doc) => {
      doc.play.resources = [{ key: 'spell:mote sigil|tst:daze-mote', used: 1 }];
    }, withSigil);
    expect(screen.getByText('0 of 1 per day')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cast Daze Mote' })).toHaveProperty('disabled', true);
  });

  it('gives a caster one row for both, which spends the free use, then a slot', () => {
    const { sheet, getDoc } = renderSorcerer(undefined, withSigil);
    expect(sheet.grantedSpells.map((g) => g.usage)).toEqual(['prepared', '1/day']);
    // "Always" to the eye, so the row's second line fits beside its chips;
    // the full words on hover and to a screen reader.
    const always = screen.getByTitle('Always prepared');
    expect(always.textContent).toBe('Always prepared');
    expect(always.querySelector('.sr-only')?.textContent).toBe(' prepared');
    expect(screen.getByText('1 of 1 per day')).toBeTruthy();

    // One button, so `getByRole`: it starts on the free use, beside every slot.
    fireEvent.click(screen.getByRole('button', { name: 'Cast Daze Mote' }));
    expect(tiles().slice(0, 3)).toEqual([
      '1st level slot, 4 left',
      '2nd level slot, 3 left',
      '3rd level slot, 2 left',
    ]);
    expect(tiles()).toContain('1st level, Mote Sigil, 1 left');
    expect(picked()).toBe(`uses-${keyOf(sheet)}`);
    castOn();
    expect(getDoc().play.resources).toContainEqual({ key: keyOf(sheet), used: 1 });
    expect(getDoc().play.slotsSpent[0]).toBe(0);
    expect(screen.getByText('0 of 1 per day')).toBeTruthy();

    // With it spent the row still casts, now from a slot, and the use stays spent once.
    fireEvent.click(screen.getByRole('button', { name: 'Cast Daze Mote' }));
    expect(picked()).toBe('slot-1');
    castOn();
    expect(getDoc().play.slotsSpent[0]).toBe(1);
    expect(getDoc().play.resources).toContainEqual({ key: keyOf(sheet), used: 1 });
  });

  it('takes a slot instead of the free use when a slot is picked', () => {
    const { sheet, getDoc } = renderSorcerer(undefined, withSigil);
    fireEvent.click(screen.getByRole('button', { name: 'Cast Daze Mote' }));
    castOn('slot-2');
    expect(getDoc().play.slotsSpent[1]).toBe(1);
    expect(getDoc().play.resources.find((r) => r.key === keyOf(sheet))?.used ?? 0).toBe(0);
  });

  it("moves the caster's cast on to a slot once the free use is spent behind the prompt, spending nothing", async () => {
    const { sheet, rebuild, getDoc } = renderSorcerer(undefined, withSigil);
    fireEvent.click(screen.getByRole('button', { name: 'Cast Daze Mote' }));
    expect(picked()).toBe(`uses-${keyOf(sheet)}`);

    rebuild((d) => {
      d.play.resources = [{ key: keyOf(sheet), used: 1 }];
    });
    await waitFor(() => expect(picked()).toBe('slot-1'));
    expect(getDoc().play.slotsSpent[0]).toBe(0);
    expect(getDoc().play.turn?.action).not.toBe(true);
  });

  it("lets a non-caster's cast go once its use is spent behind the prompt, marking nothing", async () => {
    const { sheet, rebuild, getDoc } = renderSorcerer(undefined, (doc) => {
      withSigil(doc);
      doc.classes = [
        { ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] },
      ];
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cast Daze Mote' }));
    expect(picked()).toBe(`uses-${keyOf(sheet)}`);

    rebuild((d) => {
      d.play.resources = [{ key: keyOf(sheet), used: 1 }];
    });
    await waitFor(() => expect(heldRollStore.getState().held).toBeNull());
    expect(getDoc().play.turn?.action).not.toBe(true);
  });
});

describe('PlayTab inherited casting ability', () => {
  it('shows the DC of the ability the feat raised', () => {
    // Level 3, so proficiency +2. Charisma 10 raised to 11 is still +0.
    renderPlay(undefined, (doc) => {
      doc.feats = [{ ref: { name: 'Mote Gift', source: 'TST' }, instanceId: 'i1' }];
    });
    // Under the spell's name, where it comes from and the ability it casts with.
    expect(screen.getByText('Mote Gift · CHA')).toBeTruthy();
    expect(screen.getByText('DC 10')).toBeTruthy();
  });
});

describe('PlayTab pick lifecycle (GAME-001)', () => {
  it('drops a pick the build invalidated, with play state untouched', async () => {
    // Spending a slot moves play state; a level drop moves neither, so only
    // the row's own refresh of the waiting cast can catch it.
    const { getDoc, rebuild } = renderSorcerer();
    fireEvent.click(screen.getByTitle('Searing Bolt fire damage'));
    act(() => pickHeldTile('slot-3'));
    const spendBefore = JSON.stringify(getDoc().play.slotsSpent);

    rebuild((d) => {
      d.classes = [
        { ref: { name: 'Sorcerer', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] },
      ];
    });

    // A level-3 sorcerer has no level 3 slots, and nothing was spent to say so.
    expect(JSON.stringify(getDoc().play.slotsSpent)).toBe(spendBefore);
    await waitFor(() => expect(picked()).toBe('slot-1'));
    castOn();
    expect(getDoc().play.slotsSpent[0]).toBe(1);
    expect(getDoc().play.slotsSpent[2]).toBe(0);
  });
});

// A11Y-001: toggles that showed their state only by colour or a strike-through,
// warning icons that lucide hides and nothing else named, and repeated "Use"
// and "Cast" buttons that did not say what they act on.
describe('PlayTab accessible names and states (A11Y-001)', () => {
  // jsdom has no matchMedia and the breakdown drawer asks for one on mount.
  beforeAll(() => {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        onchange: null,
        dispatchEvent: () => false,
      }) as MediaQueryList;
  });

  it('names every control while dying, concentrating and stunned, and in an open sheet', async () => {
    const { sheet } = renderPlay((d) => {
      d.play.currentHp = 0;
      d.play.concentratingOn = { label: 'Bless' };
      d.play.conditions = [{ id: 'Stunned' }];
    });
    expect(namelessControls()).toEqual([]);

    const [die, total] = Object.entries(sheet.hitDice)[0] ?? [];
    expect(
      screen.getByRole('button', { name: `Spend a hit die, ${total} of ${total} ${die} left` }),
    ).toBeTruthy();
    // Stunned's own controls (its rules, its removal) are on the condition
    // strip now; ConditionStrip.test.tsx names them.

    // Portaled sheet content renders outside the tab, so sweep it once open.
    fireEvent.click(screen.getByRole('button', { name: 'How is this worked out?' }));
    expect(await screen.findByRole('textbox', { name: 'Override Max HP' })).toBeTruthy();
    expect(namelessControls()).toEqual([]);
  });

  it('reads out the warnings a hidden icon carries, and names Cast after its spell', () => {
    renderSorcerer(
      (d) => {
        d.play.conditions = [{ id: 'Stunned' }];
      },
      (d) => {
        d.classes = [
          {
            ref: { name: 'Warrior', source: 'TST' },
            subclass: { name: 'Path of Tests', source: 'TST' },
            levels: 3,
            hp: ['avg', 'avg', 'avg'],
          },
          ...d.classes,
        ];
      },
    );
    expect(namelessControls()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Cast Bless' })).toBeTruthy();
    expect(
      screen.getAllByText(/^Stunned: you can't speak, and this spell has a verbal component$/)
        .length,
    ).toBeGreaterThan(0);
  });

  it('warns of a verbal component under 2024 Incapacitated, which leaves you speechless, and not under 2014', () => {
    const incapacitated = (d: CharacterDoc) => {
      d.play.conditions = [{ id: 'Incapacitated' }];
    };
    renderSorcerer(incapacitated, (d) => {
      d.rulesVersion = '2024';
    });
    expect(
      screen.getAllByText(/^Incapacitated: you can't speak, and this spell has a verbal component$/)
        .length,
    ).toBeGreaterThan(0);
    cleanup();

    renderSorcerer(incapacitated);
    expect(screen.queryAllByText(/you can't speak/)).toEqual([]);
  });

  it('reports each toggle as not pressed on a fresh sheet', () => {
    renderPlay();
    expect(screen.getByRole('button', { name: 'Inspiration', pressed: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Concentration', pressed: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Action', pressed: false })).toBeTruthy();
    // The condition toggles are in the condition picker: ConditionStrip.test.tsx.
  });

  it('reports each toggle that is on as pressed', () => {
    renderPlay((d) => {
      d.play.inspiration = true;
      d.play.concentratingOn = { label: 'Bless' };
      d.play.turn = { action: true, bonus: false, reaction: false };
      d.play.conditions = [{ id: 'Poisoned' }];
      d.play.currentHp = 0;
      d.play.deathSaves = { success: 1, fail: 0 };
    });
    expect(screen.getByRole('button', { name: 'Inspiration', pressed: true })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Concentrating on Bless', pressed: true }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Action', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bonus action', pressed: false })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Death save success 1', pressed: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Death save success 2', pressed: false }),
    ).toBeTruthy();
  });
});

describe('PlayTab hit point meter (A11Y-002)', () => {
  it('reports current and maximum hit points, and follows a damage tap', () => {
    // The sorcerer sheet rerenders on every update, so the meter is read live.
    const { sheet } = renderSorcerer((d) => {
      d.play.tempHp = 3;
    });
    const max = sheet.maxHp.value;
    const meter = screen.getByRole('meter', { name: 'Hit points' });
    expect(meter.getAttribute('aria-valuemin')).toBe('0');
    expect(meter.getAttribute('aria-valuemax')).toBe(String(max));
    expect(meter.getAttribute('aria-valuenow')).toBe(String(max));
    expect(meter.getAttribute('aria-valuetext')).toBe(`${max} of ${max}, plus 3 temporary`);

    // Temp HP soaks damage first: 3 of the 5 come off it, 2 off current.
    fireEvent.click(screen.getByRole('button', { name: 'Damage 5 hit points' }));
    const after = screen.getByRole('meter', { name: 'Hit points' });
    expect(after.getAttribute('aria-valuenow')).toBe(String(max - 2));
    expect(after.getAttribute('aria-valuetext')).toBe(`${max - 2} of ${max}`);
  });

  it('says the HP on screen when a house rule leaves it above max', () => {
    // The overage banner lets a player keep HP over a lowered maximum. The
    // value has to stay in range; the spoken text must not quietly cap it.
    const { sheet } = renderSorcerer((d) => {
      d.play.currentHp = d.play.currentHp + 4;
    });
    const max = sheet.maxHp.value;
    const meter = screen.getByRole('meter', { name: 'Hit points' });
    expect(meter.getAttribute('aria-valuenow')).toBe(String(max));
    expect(meter.getAttribute('aria-valuetext')).toBe(`${max + 4} of ${max}`);
  });
});

// A11Y-002: HP is said once it settles, never per tap. A run of steppers is one
// change to a listener, so only where it ends is spoken.
describe('PlayTab hit point announcements (A11Y-002)', () => {
  const spoken = () => getAnnouncerState().messages.map((m) => m.text);

  afterEach(() => {
    resetAnnouncer();
    vi.useRealTimers();
  });

  it('says a burst of damage taps once, with where it ended', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    resetAnnouncer();
    const { start, sheet } = renderPlay();
    const max = sheet.maxHp.value;
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByLabelText('Damage 1 hit point'));
      act(() => vi.advanceTimersByTime(100));
    }
    // Nothing while the taps keep coming, or just after.
    act(() => vi.advanceTimersByTime(HP_SETTLE_MS - 200));
    expect(getAnnouncerState().emitted).toBe(0);
    act(() => vi.advanceTimersByTime(200));
    expect(spoken()).toEqual([`${start - 5} of ${max} hit points`]);
    act(() => vi.advanceTimersByTime(HP_SETTLE_MS * 5));
    expect(getAnnouncerState().emitted).toBe(1);
  });

  it('drops an HP line still settling when the tab goes away', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    resetAnnouncer();
    renderPlay();
    fireEvent.click(screen.getByLabelText('Damage 1 hit point'));
    act(() => vi.advanceTimersByTime(HP_SETTLE_MS / 2));
    cleanup();
    act(() => vi.advanceTimersByTime(HP_SETTLE_MS * 2));
    expect(getAnnouncerState().emitted).toBe(0);
  });

  it('says where an exact amount from the HP sheet left it', async () => {
    resetAnnouncer();
    const { sheet: derived, getDoc } = renderPlay();
    const max = derived.maxHp.value;
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`/ ${max}\\s*hit points`) }));
    const sheet = await screen.findByRole('dialog', { name: 'Hit points' });
    fireEvent.click(
      within(within(sheet).getByRole('group', { name: 'Keypad' })).getByRole('button', {
        name: '7',
      }),
    );
    fireEvent.click(within(sheet).getByRole('button', { name: 'Take 7 damage' }));
    expect(getDoc().play.currentHp).toBe(max - 7);
    await waitFor(() => expect(spoken()).toEqual([`${max - 7} of ${max} hit points`]), {
      timeout: HP_SETTLE_MS + 1000,
    });
  });
});

describe('PlayTab while game data is still landing', () => {
  it('does not call spent slots over a limit its class has not delivered yet', () => {
    renderPlay(
      (d) => {
        d.play.slotsSpent[0] = 1;
      },
      (d) => {
        d.classes = [{ ref: { name: 'Not Here Yet', source: 'TST' }, levels: 3, hp: [] }];
      },
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bring within limits' })).toBeNull();
  });

  it('does once the class is there and a limit really was lowered', () => {
    renderPlay((d) => {
      d.play.slotsSpent[0] = 1;
    });
    expect(screen.getByRole('alert').textContent).toMatch(/Level 1 spell slots spent: 1 → max 0/);
  });
});

describe('PlayTab HP card (DS-001 HitPoints)', () => {
  it('keeps temp HP on a chip of its own, named for what it holds', () => {
    renderPlay();
    expect(screen.getByRole('button', { name: 'Temp HP' })).toBeTruthy();
    cleanup();
    renderPlay((d) => {
      d.play.tempHp = 5;
    });
    const chip = screen.getByRole('button', { name: '+5 temp hit points' });
    expect(chip.textContent).toBe('+5 temp');
  });

  it('says hit dice in words, and cannot spend one that is not there', () => {
    const { getDoc } = renderPlay((d) => {
      d.play.hitDiceSpent = { d10: 3 };
    });
    const die = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Spend a hit die, 0 of 3 d10 left',
    });
    expect(die.textContent).toBe('0 of 3 d10');
    expect(die.disabled).toBe(true);
    fireEvent.click(die);
    expect(getDoc().play.hitDiceSpent.d10).toBe(3);
  });
});

describe('PlayTab numbers', () => {
  it('shows a negative with a true minus, and rolls it with the hyphen dice read', () => {
    renderPlay(undefined, (d) => {
      d.abilities.base.dex = 8;
    });
    const initiative = screen.getByRole('button', { name: /Initiative/ });
    expect(initiative.textContent).toContain('\u22121');
    // The prompt opens; Initiative tapped again rolls it.
    fireEvent.click(initiative);
    fireEvent.click(initiative);
    expect(rollLogStore.getState().rolls[0]?.expr).toMatch(/-1$/);
  });

  it('says each spell slot level as an ordinal beside its pips', () => {
    renderPlay(undefined, (d) => {
      d.classes = [{ ref: { name: 'Sorcerer', source: 'TST' }, levels: 3, hp: [] }];
    });
    expect(screen.getByText('1st')).toBeTruthy();
    expect(screen.getByText('4 of 4')).toBeTruthy();
  });
});

describe('PlayTab toggles', () => {
  it('says On or Off to the eye, and leaves the state to aria-pressed in the name', () => {
    renderPlay();
    const off = screen.getByRole('button', { name: 'Inspiration', pressed: false });
    expect(off.textContent).toBe('InspirationOff');
    expect(screen.getByRole('button', { name: 'Concentration' }).textContent).toBe(
      'ConcentrationOff',
    );
    cleanup();
    renderPlay((d) => {
      d.play.inspiration = true;
      d.play.concentratingOn = { label: 'Bless' };
    });
    expect(screen.getByRole('button', { name: 'Inspiration', pressed: true }).textContent).toBe(
      'InspirationOn',
    );
    expect(
      screen.getByRole('button', { name: 'Concentrating on Bless', pressed: true }).textContent,
    ).toContain('Concentrating: ');
  });
});

describe('PlayTab turn tracker (DS-001 TurnTracker)', () => {
  it('says its state with its mark, no word, and keeps each name whatever its state', () => {
    renderPlay((d) => {
      d.play.turn = { action: true, bonus: false, reaction: false };
    });
    const action = screen.getByRole('button', { name: 'Action', pressed: true });
    const bonus = screen.getByRole('button', { name: 'Bonus action', pressed: false });
    // No Ready or Used (plan PR 15): the name is all the tile says.
    expect(action.textContent).toBe('Action');
    expect(bonus.textContent).toBe('Bonus action');
    // Used strikes the name and leaves its mark hollow; ready fills it.
    expect(within(action).getByText('Action').className).toContain('line-through');
    const filled = (tile: HTMLElement) =>
      [...tile.querySelectorAll('svg[data-economy] path')].some(
        (p) => p.getAttribute('fill') === 'currentColor',
      );
    expect(filled(action)).toBe(false);
    expect(filled(bonus)).toBe(true);
  });
});

describe('PlayTab HP tip (DS-001 Hint)', () => {
  const TIP = 'Tap the number to type an exact amount.';
  // Other tests here tap the number, which dismisses the tip for the file.
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('shows once, and stays dismissed on this device', () => {
    const { start } = renderPlay();
    expect(screen.getByText(TIP)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss tip' }));
    expect(screen.queryByText(TIP)).toBeNull();
    // Focus goes to the number the tip was about, not the page.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: new RegExp(`^${start} / ${start}`) }),
    );
    cleanup();
    renderPlay();
    expect(screen.queryByText(TIP)).toBeNull();
  });

  it('goes for good once the number is tapped', () => {
    const { start } = renderPlay();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${start} / ${start}`) }));
    expect(screen.queryByText(TIP)).toBeNull();
    cleanup();
    renderPlay();
    expect(screen.queryByText(TIP)).toBeNull();
  });

  it('no longer puts the old how-to line on the card', () => {
    renderPlay();
    expect(screen.queryByText(/tap ±1 or ±5/)).toBeNull();
  });
});

describe('PlayTab action costs', () => {
  const origin = 'Test feature';
  const POOL = { key: 'pool', label: 'Test Pool (d6)', max: 3, resetOn: 'long', origin } as const;
  type SheetAction = NonNullable<CharacterSheetState['sheet']>['actions'][number];
  type SheetResource = NonNullable<CharacterSheetState['sheet']>['resources'][number];

  /**
   * A Warrior's Play tab with these actions and one pool, re-read after each save;
   * `build` changes what the sheet is derived from (another class for slots).
   */
  function renderCosts(
    actions: Array<Partial<SheetAction>>,
    moreResources: readonly SheetResource[] = [],
    build?: (doc: CharacterDoc) => void,
  ) {
    const doc = newCharacterDoc('p1', 'Hero', 't');
    doc.abilities.method = 'manual';
    doc.classes = [
      { ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] },
    ];
    doc.play.hpInitialized = true;
    doc.play.currentHp = 10;
    build?.(doc);
    let current = doc;
    const sheetNow = () => {
      const sheet = deriveSheet(current, makeTestContext());
      sheet.resources.push({ ...POOL }, ...moreResources);
      sheet.actions.push(...actions.map((a) => ({ origin, ...a }) as SheetAction));
      return sheet;
    };
    let lastLabel: string | undefined;
    const update = (recipe: (d: CharacterDoc) => void, label?: string) => {
      const d = structuredClone(current);
      recipe(d);
      current = d;
      lastLabel = label;
      rerender();
    };
    const ctxValue = () =>
      ({
        doc: current,
        sheet: sheetNow(),
        update,
        loadStatus: 'ready',
        missing: false,
        error: null,
        saveStatus: 'saved',
        retryLoad: () => undefined,
      }) as unknown as CharacterSheetState;
    const routes = () => [
      {
        path: '/',
        element: <Outlet context={ctxValue()} />,
        children: [{ index: true, element: <PlayTab /> }],
      },
    ];
    const view = render(<RouterProvider router={createMemoryRouter(routes())} />);
    const rerender = () => view.rerender(<RouterProvider router={createMemoryRouter(routes())} />);
    return {
      used: () => current.play.resources.find((r) => r.key === 'pool')?.used ?? 0,
      usedOf: (key: string) => current.play.resources.find((r) => r.key === key)?.used ?? 0,
      turn: () => current.play.turn,
      play: () => current.play,
      logged: () => lastLabel,
      spendPool: (amount: number) =>
        update((d) => {
          d.play.resources.push({ key: 'pool', used: amount });
        }),
      /** Changes the doc with no render, so the buttons still act on what they last saw. */
      refillUnseen: () => {
        current = structuredClone(current);
        current.play.resources = current.play.resources.filter((r) => r.key !== 'pool');
      },
      /** Changes play state with no render, as a tap on the sheet behind a waiting prompt. */
      changeUnseen: (recipe: (d: CharacterDoc) => void) => {
        current = structuredClone(current);
        recipe(current);
      },
    };
  }

  const useButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Use Quick Step' });

  it('spends the amount the cost names and marks the slot', () => {
    const { used, turn } = renderCosts([
      { economy: 'bonus', label: 'Quick Step', cost: { resource: 'pool', amount: 2 } },
    ]);
    fireEvent.click(useButton());
    expect(used()).toBe(2);
    expect(turn()?.bonus).toBe(true);
  });

  it('turns the button off when the pool cannot pay', () => {
    const { used } = renderCosts([
      { economy: 'action', label: 'Quick Step', cost: { resource: 'pool', amount: 2 } },
    ]);
    fireEvent.click(useButton());
    expect(useButton().disabled).toBe(true);
    expect(useButton().title).toBe('Not enough Test Pool');
    expect(used()).toBe(2);
  });

  it('spends on a rider without marking any slot', () => {
    const { used, turn } = renderCosts([
      { economy: 'none', label: 'Quick Step', cost: { resource: 'pool', amount: 1 } },
    ]);
    fireEvent.click(useButton());
    expect(used()).toBe(1);
    expect(turn()?.action ?? false).toBe(false);
    expect(turn()?.bonus ?? false).toBe(false);
    expect(turn()?.reaction ?? false).toBe(false);
  });

  it('records a rolled use only while the pool can pay', () => {
    const rolled = (amount: number) => ({
      economy: 'action' as const,
      label: 'Quick Step',
      roll: '1d4',
      cost: { resource: 'pool', amount },
    });
    const first = renderCosts([rolled(2)]);
    const chip = () => screen.getByTitle('Quick Step');
    fireEvent.click(chip());
    expect(first.used()).toBe(0);
    fireEvent.click(chip());
    expect(first.used()).toBe(2);
    expect(first.turn()?.action).toBe(true);
    // One left of three: the dice roll, and nothing more is spent.
    fireEvent.click(chip());
    fireEvent.click(chip());
    expect(first.used()).toBe(2);
    cleanup();

    // Short from the start: nothing is spent and the slot stays open.
    const short = renderCosts([rolled(4)]);
    fireEvent.click(chip());
    fireEvent.click(chip());
    expect(short.used()).toBe(0);
    expect(short.turn()?.action ?? false).toBe(false);
  });

  it('shows a chip per slot of one feature, each naming its slot and spending its own way', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { usedOf, turn } = renderCosts(
      [
        { economy: 'action', label: 'Quick Step' },
        { economy: 'bonus', label: 'Quick Step', spendsNoUse: true },
      ],
      [{ key: 'own', label: 'Quick Step', max: 1, resetOn: 'long', origin }],
    );
    const actions = within(
      screen.getByRole('heading', { name: 'Actions' }).closest('section') as HTMLElement,
    );
    expect(actions.getByText('Action · 1 of 1 left')).toBeTruthy();
    expect(actions.getByText('Bonus action')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Use Quick Step, bonus action' }));
    expect(usedOf('own')).toBe(0);
    expect(turn()?.bonus).toBe(true);
    expect(turn()?.action ?? false).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Use Quick Step, action' }));
    expect(usedOf('own')).toBe(1);
    expect(turn()?.action).toBe(true);
    // Each chip keeps its own row: React warns when two share a key.
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    errors.mockRestore();
  });

  it('names no slot on a chip whose name is its own', () => {
    renderCosts([
      { economy: 'action', label: 'Quick Step' },
      { economy: 'bonus', label: 'Slow Step' },
    ]);
    expect(useButton()).toBeTruthy();
    const actions = within(
      screen.getByRole('heading', { name: 'Actions' }).closest('section') as HTMLElement,
    );
    expect(actions.queryByText('Action')).toBeNull();
    expect(actions.queryByText('Bonus action')).toBeNull();
  });

  it('warns about a condition on an action, not on a rider', () => {
    renderCosts([
      { economy: 'none', label: 'Quick Step', cost: { resource: 'pool', amount: 1 } },
      { economy: 'action', label: 'Slow Step' },
    ]);
    expect(screen.queryByText(/normally can't take/)).toBeNull();
  });

  it('offers a free use and a paid one, each doing only that', () => {
    const { used, turn } = renderCosts([
      {
        economy: 'bonus',
        label: 'Quick Step',
        cost: { resource: 'pool', amount: 1, optional: true },
      },
    ]);
    fireEvent.click(useButton());
    expect(used()).toBe(0);
    expect(turn()?.bonus).toBe(true);
    const paid = screen.getByRole('button', { name: 'Use Quick Step, spending 1 Test Pool' });
    expect(paid.textContent).toBe('+1 Test Pool');
    fireEvent.click(paid);
    expect(used()).toBe(1);
  });

  it('leaves the spending to the player when the amount varies', () => {
    const { used, turn } = renderCosts([
      { economy: 'action', label: 'Quick Step', cost: { resource: 'pool', amount: 'varies' } },
    ]);
    fireEvent.click(useButton());
    expect(used()).toBe(0);
    expect(turn()?.action).toBe(true);
  });

  it('has no button for a rider whose amount the player decides, and still says the pool', () => {
    renderCosts([
      { economy: 'none', label: 'Quick Step', cost: { resource: 'pool', amount: 'varies' } },
    ]);
    expect(screen.queryByRole('button', { name: 'Use Quick Step' })).toBeNull();
    expect(screen.getByText('Test Pool: you choose, 3 of 3 left')).toBeTruthy();
  });

  it('offers Restore only at no uses left, and it pays without taking a slot', () => {
    const { used, turn, usedOf, logged } = renderCosts(
      [{ economy: 'none', label: 'Quick Step', buyBack: { resource: 'pool', amount: 2 } }],
      [{ key: 'own', label: 'Quick Step', max: 1, resetOn: 'long', origin }],
    );
    const restore = () =>
      screen.queryByRole<HTMLButtonElement>('button', {
        name: 'Restore Quick Step, spending 2 Test Pool',
      });
    expect(screen.getByText('1 of 1 left · Test Pool: 2 to restore, 3 of 3 left')).toBeTruthy();
    expect(restore()).toBeNull();

    fireEvent.click(useButton());
    expect(usedOf('own')).toBe(1);
    expect(used()).toBe(0);
    expect(useButton().disabled).toBe(true);

    const button = restore();
    if (button === null) throw new Error('no Restore');
    expect(button.textContent).toBe('Restore');
    fireEvent.click(button);
    expect(usedOf('own')).toBe(0);
    expect(used()).toBe(2);
    expect(turn()?.action ?? false).toBe(false);
    expect(turn()?.bonus ?? false).toBe(false);
    expect(turn()?.reaction ?? false).toBe(false);
    expect(restore()).toBeNull();
    expect(useButton().disabled).toBe(false);
    expect(logged()).toBe('Restored Quick Step');
  });

  it('spends the use and refills the pool in one tap, when the action regains', () => {
    const { used, turn, usedOf, spendPool } = renderCosts(
      [{ economy: 'bonus', label: 'Quick Step', regains: { resource: 'pool', amount: 1 } }],
      [{ key: 'own', label: 'Quick Step', max: 1, resetOn: 'short', origin }],
    );
    expect(useButton().disabled).toBe(true);
    spendPool(2);
    fireEvent.click(useButton());
    expect(used()).toBe(1);
    expect(usedOf('own')).toBe(1);
    expect(turn()?.bonus).toBe(true);
  });

  it('takes nothing when a tap beat the render that showed the pool refilled', () => {
    const { used, turn, usedOf, spendPool, refillUnseen } = renderCosts(
      [{ economy: 'bonus', label: 'Quick Step', regains: { resource: 'pool', amount: 1 } }],
      [{ key: 'own', label: 'Quick Step', max: 1, resetOn: 'short', origin }],
    );
    spendPool(1);
    expect(useButton().disabled).toBe(false);
    refillUnseen();
    fireEvent.click(useButton());
    expect(used()).toBe(0);
    expect(usedOf('own')).toBe(0);
    expect(turn()?.bonus ?? false).toBe(false);
  });

  it('says when a pool comes back in part, on its row', () => {
    renderCosts(
      [],
      [{ key: 'own', label: 'Quick Step', max: 1, resetOn: 'long', regainOnShort: 1, origin }],
    );
    expect(screen.getByText('One back on a short rest, all on a long rest')).toBeTruthy();
  });

  it('keeps Restore in sight but off when the pool cannot pay', () => {
    const { usedOf } = renderCosts(
      [{ economy: 'none', label: 'Quick Step', buyBack: { resource: 'pool', amount: 4 } }],
      [{ key: 'own', label: 'Quick Step', max: 1, resetOn: 'long', origin }],
    );
    fireEvent.click(useButton());
    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Restore Quick Step, spending 4 Test Pool',
    });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('Not enough Test Pool');
    expect(usedOf('own')).toBe(1);
  });

  describe('paid with a spell slot or a Hit Point Die', () => {
    /** A Warrior 3 / Sorcerer 5: slots [4, 3, 2], three d10 and five d6 Hit Point Dice. */
    const caster = (doc: CharacterDoc) => {
      doc.classes.push({
        ref: { name: 'Sorcerer', source: 'TST' },
        levels: 5,
        hp: ['avg', 'avg', 'avg', 'avg', 'avg'],
      });
    };
    const OWN = { key: 'own', label: 'Quick Step', max: 1, resetOn: 'long', origin } as const;
    /** The faces the next dice show, in order (the roller draws from crypto). */
    const nextFaces = (...faces: number[]) => {
      const queue = [...faces];
      vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
        const face = queue.shift();
        if (face === undefined) throw new Error('rolled more dice than the test set up');
        if (buf instanceof Uint32Array) buf[0] = face - 1;
        return buf;
      });
    };
    afterEach(() => vi.restoreAllMocks());

    it('opens the prompt on the slots, and spends the one picked as its dice land', () => {
      const { play, turn, logged } = renderCosts(
        [
          {
            economy: 'none',
            label: 'Quick Step',
            cost: { resource: SLOT_COST, amount: 1, slotDice: { die: 8, base: 1, maxDice: 5 } },
          },
        ],
        [],
        caster,
      );
      expect(screen.getByText('Spell slots: 9 left')).toBeTruthy();
      fireEvent.click(useButton());
      expect(tiles()).toEqual([
        '1st level slot, 4 left',
        '2nd level slot, 3 left',
        '3rd level slot, 2 left',
      ]);
      expect(play().slotsSpent.slice(0, 3)).toEqual([0, 0, 0]);
      nextFaces(1, 2, 3, 4);
      castOn('slot-3');
      expect(rollLogStore.getState().rolls[0]).toMatchObject({ expr: '4d8', total: 10 });
      expect(play().slotsSpent.slice(0, 3)).toEqual([0, 0, 1]);
      expect(turn()?.action ?? false).toBe(false);
      expect(logged()).toBe('Used Quick Step with a level 3 slot');
    });

    it('spends nothing when the use or the slot went while the prompt waited', () => {
      const { play, turn, usedOf, changeUnseen } = renderCosts(
        [
          {
            economy: 'bonus',
            label: 'Quick Step',
            cost: { resource: SLOT_COST, amount: 1, ownUseToo: true },
          },
        ],
        [OWN],
        caster,
      );
      fireEvent.click(useButton());
      changeUnseen((d) => d.play.resources.push({ key: 'own', used: 1 }));
      castOn('slot-1');
      expect(play().slotsSpent.slice(0, 3)).toEqual([0, 0, 0]);
      expect(turn()?.bonus ?? false).toBe(false);

      changeUnseen((d) => {
        d.play.resources = [];
        d.play.slotsSpent = [4, 0, 0];
      });
      fireEvent.click(useButton());
      castOn('slot-1');
      expect(play().slotsSpent.slice(0, 3)).toEqual([4, 0, 0]);
      expect(usedOf('own')).toBe(0);
      expect(turn()?.bonus ?? false).toBe(false);
    });

    it("refills the pool a slot turns into by the slot's level", () => {
      const { play, used, spendPool } = renderCosts(
        [
          {
            economy: 'none',
            label: 'Quick Step',
            cost: { resource: SLOT_COST, amount: 1, slotRefills: 'pool' },
          },
        ],
        [],
        caster,
      );
      spendPool(3);
      fireEvent.click(useButton());
      castOn('slot-2');
      expect(used()).toBe(1);
      expect(play().slotsSpent.slice(0, 3)).toEqual([0, 1, 0]);
    });

    it('spends no slot when the pool it turns into filled up while the prompt waited', () => {
      const { play, used, spendPool, refillUnseen } = renderCosts(
        [
          {
            economy: 'none',
            label: 'Quick Step',
            cost: { resource: SLOT_COST, amount: 1, slotRefills: 'pool' },
          },
        ],
        [],
        caster,
      );
      spendPool(1);
      fireEvent.click(useButton());
      refillUnseen();
      castOn('slot-1');
      expect(used()).toBe(0);
      expect(play().slotsSpent.slice(0, 3)).toEqual([0, 0, 0]);
    });

    it('buys a use back with a slot of the level it names, taking nothing from the turn', () => {
      const { play, turn, usedOf, logged, changeUnseen } = renderCosts(
        [
          {
            economy: 'bonus',
            label: 'Quick Step',
            buyBack: { resource: SLOT_COST, amount: 1, minLevel: 2 },
          },
        ],
        [OWN],
        caster,
      );
      fireEvent.click(useButton());
      expect(usedOf('own')).toBe(1);
      expect(turn()?.bonus).toBe(true);
      changeUnseen((d) => {
        d.play.turn = { action: false, bonus: false, reaction: false };
      });
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Restore Quick Step, spending a level 2+ spell slot',
        }),
      );
      expect(tiles()).toEqual(['2nd level slot, 3 left', '3rd level slot, 2 left']);
      castOn();
      expect(usedOf('own')).toBe(0);
      expect(play().slotsSpent.slice(0, 3)).toEqual([0, 1, 0]);
      expect(logged()).toBe('Restored Quick Step with a level 2 slot');
      expect(turn()?.bonus).toBe(false);
    });

    it('prompts first even when only one Hit Point Die size is left, and heals once confirmed', () => {
      const { play, turn, logged } = renderCosts(
        [
          {
            economy: 'bonus',
            label: 'Quick Step',
            cost: { resource: HIT_DIE_COST, amount: 1, hitDieHeals: 'roll' },
          },
        ],
        [],
        (d) => {
          caster(d);
          d.play.hitDiceSpent = { d6: 5 };
        },
      );
      fireEvent.click(useButton());
      expect(waiting().picked).toBe('d10');
      expect(play().hitDiceSpent).toEqual({ d6: 5 });
      expect(play().currentHp).toBe(10);
      nextFaces(7);
      castOn('d10');
      expect(play().hitDiceSpent).toEqual({ d6: 5, d10: 1 });
      expect(play().currentHp).toBe(17);
      expect(turn()?.bonus).toBe(true);
      expect(logged()).toBe('Used Quick Step (d10)');
    });

    it('asks which size with more than one, and heals by the roll once it lands', () => {
      const { play } = renderCosts(
        [
          {
            economy: 'none',
            label: 'Quick Step',
            cost: { resource: HIT_DIE_COST, amount: 1, hitDieHeals: 'rollPlusCon' },
          },
        ],
        [],
        (d) => {
          caster(d);
          d.abilities.base = { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10 };
        },
      );
      fireEvent.click(useButton());
      expect(waiting().groups[0]?.tiles.map((t) => t.head)).toEqual(['d10', 'd6']);
      nextFaces(4);
      castOn('d6');
      expect(rollLogStore.getState().rolls[0]).toMatchObject({ expr: '1d6+2', total: 6 });
      expect(play().hitDiceSpent).toEqual({ d6: 1 });
      expect(play().currentHp).toBe(16);
    });

    it('heals at least what the feature names, however low the roll', () => {
      const atLeast = (hitDieAtLeast?: number) => {
        cleanup();
        const { play } = renderCosts(
          [
            {
              economy: 'none',
              label: 'Quick Step',
              cost: {
                resource: HIT_DIE_COST,
                amount: 1,
                hitDieHeals: 'rollPlusCon',
                ...(hitDieAtLeast !== undefined ? { hitDieAtLeast } : {}),
              },
            },
          ],
          [],
          (d) => {
            d.abilities.base = { str: 10, dex: 10, con: 6, int: 10, wis: 10, cha: 10 };
          },
        );
        nextFaces(1);
        fireEvent.click(useButton());
        castOn();
        return play().currentHp;
      };
      expect(atLeast(1)).toBe(11);
      expect(atLeast()).toBe(10);
    });
  });
});

describe('PlayTab duplicate attack keys and death save cancellation', () => {
  it('renders multiple equipped weapons with the same label without duplicate key warnings', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      renderPlay(undefined, (d) => {
        d.equipment = [
          {
            id: 'staff-1',
            custom: {
              name: 'Quarterstaff',
              attack: { toHitBonus: 3, damage: '1d6+1', damageType: 'bludgeoning' },
            },
            qty: 1,
            equipped: true,
            attuned: false,
          },
          {
            id: 'staff-2',
            custom: {
              name: 'Quarterstaff',
              attack: { toHitBonus: 3, damage: '1d6+1', damageType: 'bludgeoning' },
            },
            qty: 1,
            equipped: true,
            attuned: false,
          },
        ];
      });
      expect(screen.getAllByText('Quarterstaff')).toHaveLength(2);
      expect(
        errors.mock.calls.some((args) => args.some((a) => String(a).includes('same key'))),
      ).toBe(false);
    } finally {
      errors.mockRestore();
    }
  });

  it('cancels an orphaned Death save roll prompt when healed above 0 HP', () => {
    renderPlay((d) => {
      d.play.currentHp = 0;
    });
    fireEvent.click(screen.getByRole('button', { name: /Roll save/ }));
    expect(heldRollStore.getState().held?.ask?.label).toBe('Death save');

    fireEvent.click(screen.getByLabelText('Heal 1 hit point'));
    expect(heldRollStore.getState().held).toBeNull();
  });

  it('keeps an unrelated held roll prompt when healed', () => {
    renderPlay((d) => {
      d.play.currentHp = 5;
    });
    fireEvent.click(screen.getByRole('button', { name: /Initiative/ }));
    expect(heldRollStore.getState().held?.ask?.label).toBe('Initiative');

    fireEvent.click(screen.getByLabelText('Heal 1 hit point'));
    expect(heldRollStore.getState().held?.ask?.label).toBe('Initiative');
  });
});
