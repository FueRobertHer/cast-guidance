// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, type DataEntity, newCharacterDoc } from '@/engine/types';
import { setQuickRoll } from '@/lib/quickRoll';
import { cancelHeld, heldRollStore } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as PlayTab } from './PlayTab';

/** Synthetic cantrip and leveled attack spells layered onto the shared test world. */
const EXTRA_SPELLS: DataEntity[] = [
  {
    name: 'Spark Bolt',
    source: 'TST',
    level: 0,
    school: 'V',
    time: [{ number: 1, unit: 'action' }],
    spellAttack: ['R'],
    entries: ['Make a ranged spell attack dealing {@damage 1d10} fire damage.'],
  },
  {
    name: 'Radiant Lance',
    source: 'TST',
    level: 1,
    school: 'V',
    time: [{ number: 1, unit: 'action' }],
    spellAttack: ['R'],
    entries: ['Make a ranged spell attack dealing {@damage 4d6} radiant damage.'],
  },
];

function makeAttackSpellWorld() {
  const base = makeTestContext();
  return {
    ...base,
    get: (type: string, name: string, source?: string) => {
      if (type === 'spell') {
        const hit = EXTRA_SPELLS.find(
          (s) =>
            String(s.name).toLowerCase() === name.toLowerCase() &&
            (source === undefined || String(s.source).toLowerCase() === source.toLowerCase()),
        );
        if (hit !== undefined) return hit;
      }
      return base.get(type, name, source);
    },
    byType: (type: string) =>
      type === 'spell' ? [...base.byType(type), ...EXTRA_SPELLS] : base.byType(type),
  };
}

vi.mock('@/data5e/hooks', () => ({
  useRegistry: () => makeAttackSpellWorld(),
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

beforeEach(() => {
  localStorage.clear();
  setQuickRoll(false);
  cancelHeld();
  rollLogStore.getState().clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setQuickRoll(false);
  cancelHeld();
  rollLogStore.getState().clear();
});

function renderPlay(mutate?: (doc: CharacterDoc) => void, build?: (doc: CharacterDoc) => void) {
  const doc = newCharacterDoc('p1', 'Hero', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 16 };
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] }];
  doc.equipment = [
    {
      id: 'sword-1',
      custom: {
        name: 'Longsword',
        attack: { toHitBonus: 4, damage: '1d8+2', damageType: 'slashing' },
      },
      qty: 1,
      equipped: true,
      attuned: false,
    },
  ];
  build?.(doc);
  const world = makeAttackSpellWorld();
  const sheet = deriveSheet(doc, world);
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
  const view = render(<RouterProvider router={router} />);
  return { view, sheet, getDoc: () => current };
}

describe('PlayTab responsive 2-column desktop layout', () => {
  it('places vitals/turn/rests in the left column, attacks/spells in the right, and keeps Rests last in DOM order for mobile', () => {
    const { view } = renderPlay((d) => {
      d.play.slotsSpent[0] = 1; // Triggers overages banner on non-caster Warrior
    });
    const grid = view.container.querySelector('.lg\\:grid.lg\\:grid-cols-2');
    expect(grid).not.toBeNull();

    // Overages alert stays cleanly outside the 2-column grid (full width).
    const alert = screen.getByRole('alert');
    expect(grid?.contains(alert)).toBe(false);

    // Three grid children: left-top (col 1, row 1), right (col 2, row-span-2), rests (col 1, row 2).
    const children = Array.from(grid?.children ?? []);
    expect(children).toHaveLength(3);
    const [leftTop, rightCol, rests] = children;
    expect(leftTop?.className).toContain('lg:col-start-1');
    expect(rightCol?.className).toContain('lg:col-start-2');
    expect(rightCol?.className).toContain('lg:row-span-2');
    expect(rests?.className).toContain('lg:col-start-1');
    expect(rests?.className).toContain('lg:row-start-2');

    // Left column holds HP, core stats, toggles, turn tracker, and Rests.
    expect(leftTop?.textContent).toContain('Hit points');
    expect(leftTop?.textContent).toContain('Initiative');
    expect(leftTop?.textContent).toContain('This turn');
    expect(rests?.textContent).toContain('Short rest');

    // Right column holds Attacks.
    expect(rightCol?.textContent).toContain('Attacks');
    expect(rightCol?.textContent).toContain('Longsword');

    // DOM order keeps Rests strictly after Attacks so mobile (< lg) matches single-column order.
    const attackHeading = screen.getByRole('heading', { name: 'Attacks' });
    const shortRest = screen.getByRole('button', { name: /Short rest/ });
    expect(
      attackHeading.compareDocumentPosition(shortRest) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('PlayTab Quick Roll triggers', () => {
  it('opens the prompt on 1 tap for Initiative and Death save when Quick Roll is off', () => {
    renderPlay((d) => {
      d.play.currentHp = 0;
    });
    fireEvent.click(screen.getByRole('button', { name: /Initiative/ }));
    expect(heldRollStore.getState().held?.ask?.label).toBe('Initiative');
    expect(rollLogStore.getState().rolls).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Roll save/ }));
    expect(heldRollStore.getState().held?.ask?.label).toBe('Death save');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
  });

  it('rolls Initiative, Death save, and Weapon attacks immediately on 1 tap when Quick Roll is on, and opens prompt on right-click', () => {
    setQuickRoll(true);
    // Fixed d20 face = 14 (death save success >= 10, attack hit).
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 13;
      return buf;
    });
    const { getDoc } = renderPlay((d) => {
      d.play.currentHp = 0;
    });

    // Initiative 1-tap rolls immediately.
    const initiative = screen.getByRole('button', { name: /Initiative/ });
    fireEvent.click(initiative);
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]?.label).toBe('Initiative');

    // Right-clicking Initiative opens the prompt.
    const initMenu = createEvent.contextMenu(initiative);
    fireEvent(initiative, initMenu);
    expect(initMenu.defaultPrevented).toBe(true);
    expect(heldRollStore.getState().held?.ask?.label).toBe('Initiative');

    // Death save 1-tap rolls immediately and tallies a success.
    const deathBtn = screen.getByRole('button', { name: /Roll save/ });
    fireEvent.click(deathBtn);
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]?.label).toBe('Death save');
    expect(getDoc().play.deathSaves.success).toBe(1);

    // Right-clicking Death save opens the prompt.
    const deathMenu = createEvent.contextMenu(deathBtn);
    fireEvent(deathBtn, deathMenu);
    expect(deathMenu.defaultPrevented).toBe(true);
    expect(heldRollStore.getState().held?.ask?.label).toBe('Death save');

    // Weapon attack 1-tap rolls immediately and marks the Action used.
    const attackChip = screen.getByTitle('Longsword attack');
    fireEvent.click(attackChip);
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]?.label).toBe('Longsword attack');
    expect(getDoc().play.turn?.action).toBe(true);

    // Right-clicking weapon attack opens the prompt.
    const atkMenu = createEvent.contextMenu(attackChip);
    fireEvent(attackChip, atkMenu);
    expect(atkMenu.defaultPrevented).toBe(true);
    expect(heldRollStore.getState().held?.ask?.label).toBe('Longsword attack');
  });

  it('quick-rolls cantrip spell attacks on 1 tap, but still opens the Cast prompt for slot-spending spell attacks', () => {
    setQuickRoll(true);
    const { getDoc } = renderPlay(undefined, (d) => {
      d.classes = [
        { ref: { name: 'Sorcerer', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] },
      ];
      d.spellcasting = {
        'sorcerer|tst': {
          known: [
            { name: 'Spark Bolt', source: 'TST' },
            { name: 'Radiant Lance', source: 'TST' },
          ],
          prepared: [
            { name: 'Spark Bolt', source: 'TST' },
            { name: 'Radiant Lance', source: 'TST' },
          ],
        },
      };
    });

    // Cantrip spell attack: 1 tap rolls immediately with no cast prompt.
    const cantrip = screen.getByTitle('Spark Bolt spell attack');
    fireEvent.click(cantrip);
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]?.label).toBe('Spark Bolt spell attack');

    // Leveled spell attack: MUST still open the Cast prompt so no slot is spent accidentally.
    const leveled = screen.getByTitle('Radiant Lance spell attack');
    fireEvent.click(leveled);
    expect(heldRollStore.getState().held?.cast?.spell).toBe('Radiant Lance');
    expect(getDoc().play.slotsSpent[0]).toBe(0);
  });
});
