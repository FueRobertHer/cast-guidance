// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { QUICK_ROLL_HOLD_MS, setQuickRoll } from '@/lib/quickRoll';
import { cancelHeld, heldRollStore } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as StatsTab } from './StatsTab';

vi.mock('@/data5e/hooks', () => ({ useRegistry: () => makeTestContext() }));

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
  vi.useRealTimers();
  setQuickRoll(false);
  cancelHeld();
  rollLogStore.getState().clear();
});

function renderStats(mutate?: (doc: CharacterDoc) => void) {
  const doc = newCharacterDoc('c1', 'Hero', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] }];
  doc.choices = { 'class:warrior|tst:skill:0': ['Athletics', 'Intimidation'] };
  mutate?.(doc);
  const sheet = deriveSheet(doc, makeTestContext());
  const context = { doc, sheet, update: () => undefined } as unknown as CharacterSheetState;
  const router = createMemoryRouter([
    {
      path: '/',
      element: <Outlet context={context} />,
      children: [{ index: true, element: <StatsTab /> }],
    },
  ]);
  render(<RouterProvider router={router} />);
}

describe('StatsTab Quick Roll', () => {
  it('opens the prompt on 1 tap when Quick Roll is off (default)', () => {
    renderStats();
    fireEvent.click(screen.getByRole('button', { name: 'Roll STR check (+2)' }));
    expect(heldRollStore.getState().held?.ask?.label).toBe('STR check');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
  });

  it('rolls ability checks, saves, and skills immediately on 1 tap when Quick Roll is on', () => {
    setQuickRoll(true);
    renderStats((d) => {
      // Poisoned imposes disadvantage on ability checks (including skills), not saves.
      d.play.conditions = [{ id: 'Poisoned' }];
    });

    fireEvent.click(screen.getByRole('button', { name: 'Roll STR check (+2)' }));
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]).toMatchObject({
      label: 'STR check',
      expr: '1d20+2',
    });
    expect(rollLogStore.getState().rolls[0]?.meta?.cue).toContain('Disadvantage: Poisoned');

    fireEvent.click(screen.getByRole('button', { name: /STR \+4/ }));
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]).toMatchObject({
      label: 'STR save',
      expr: '1d20+4',
    });

    fireEvent.click(screen.getByRole('button', { name: /Athletics/ }));
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]).toMatchObject({
      label: 'Athletics check',
      expr: '1d20+4',
    });
    expect(rollLogStore.getState().rolls[0]?.meta?.cue).toContain('Disadvantage: Poisoned');
  });

  it('opens the Dis / Normal / Adv prompt on right-click for ability, save, and skill buttons', () => {
    setQuickRoll(true);
    renderStats();

    const strCheck = screen.getByRole('button', { name: 'Roll STR check (+2)' });
    const checkEvent = createEvent.contextMenu(strCheck);
    fireEvent(strCheck, checkEvent);
    expect(checkEvent.defaultPrevented).toBe(true);
    expect(heldRollStore.getState().held?.ask?.label).toBe('STR check');
    expect(rollLogStore.getState().rolls).toHaveLength(0);

    const strSave = screen.getByRole('button', { name: /STR \+4/ });
    const saveEvent = createEvent.contextMenu(strSave);
    fireEvent(strSave, saveEvent);
    expect(saveEvent.defaultPrevented).toBe(true);
    expect(heldRollStore.getState().held?.ask?.label).toBe('STR save');

    const skill = screen.getByRole('button', { name: /Athletics/ });
    const skillEvent = createEvent.contextMenu(skill);
    fireEvent(skill, skillEvent);
    expect(skillEvent.defaultPrevented).toBe(true);
    expect(heldRollStore.getState().held?.ask?.label).toBe('Athletics check');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
  });

  it('opens the prompt on touch long-press of a skill row', () => {
    vi.useFakeTimers();
    setQuickRoll(true);
    renderStats();

    const skill = screen.getByRole('button', { name: /Athletics/ });
    fireEvent.pointerDown(skill, { pointerType: 'touch', isPrimary: true, clientX: 0, clientY: 0 });
    act(() => vi.advanceTimersByTime(QUICK_ROLL_HOLD_MS));
    expect(heldRollStore.getState().held?.ask?.label).toBe('Athletics check');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
  });
});
