// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { namelessControls } from '../../../../tests-fixtures/a11y';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';

const dialogs = vi.hoisted(() => ({
  askConfirm: vi.fn<(...args: unknown[]) => Promise<boolean>>(() => Promise.resolve(true)),
}));
vi.mock('@/ui/dialogs', () => dialogs);

import { Component as FeaturesTab } from './FeaturesTab';

afterEach(() => {
  cleanup();
  dialogs.askConfirm.mockReset();
  dialogs.askConfirm.mockResolvedValue(true);
});

function renderFeatures(initial?: Partial<CharacterDoc>) {
  const ctx = makeTestContext();
  const base = Object.assign(newCharacterDoc('f1', 'Lyra', 't'), initial);
  let latest = base;

  function Host() {
    const [doc, setDoc] = useState(base);
    latest = doc;
    const sheet = deriveSheet(doc, ctx);
    const update = (recipe: (d: CharacterDoc) => void) => {
      setDoc((prev) => {
        const next = structuredClone(prev);
        recipe(next);
        latest = next;
        return next;
      });
    };
    const state: CharacterSheetState = {
      doc,
      sheet,
      loadStatus: 'ready',
      missing: false,
      error: null,
      saveStatus: 'saved',
      update,
      restore: () => Promise.resolve(true),
      retryLoad: () => undefined,
      data: { status: 'ready', error: null, retry: () => undefined },
    };
    return <Outlet context={state} />;
  }

  const router = createMemoryRouter(
    [{ path: '/', element: <Host />, children: [{ index: true, element: <FeaturesTab /> }] }],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return { getDoc: () => latest };
}

function openDisclosure(title: string) {
  const summary = screen.getByText(title).closest('summary');
  if (summary === null) throw new Error(`missing summary for ${title}`);
  fireEvent.click(summary);
}

describe('FeaturesTab feature rows', () => {
  it("says a subclass's own feature by its level alone, with no stray dot before it", () => {
    renderFeatures({
      classes: [
        {
          ref: { name: 'Warrior', source: 'TST' },
          subclass: { name: 'Path of Tests', source: 'TST' },
          levels: 3,
          hp: ['avg', 'avg', 'avg'],
        },
      ],
    });
    const summaries = [...document.querySelectorAll('summary')].map((s) =>
      [...s.querySelectorAll('span > span')].map((x) => x.textContent),
    );
    expect(summaries).toContainEqual(['Path of Tests', 'level 3']);
    // Any other feature still says where it is from.
    expect(summaries).toContainEqual(['Warrior Path', 'Warrior · level 3']);
  });
});

describe('FeaturesTab bio, campaign log, and notes', () => {
  it('saves and cleans structured Character bio fields alongside freeform notes', () => {
    const { getDoc } = renderFeatures({ notes: 'Existing freeform note' });
    openDisclosure('Character bio');
    expect(namelessControls()).toEqual([]);

    // Freeform notes stay intact.
    const notes = screen.getByLabelText('Notes') as HTMLTextAreaElement;
    expect(notes.value).toBe('Existing freeform note');

    // Fill structured Appearance and Backstory fields.
    fireEvent.change(screen.getByLabelText('Appearance'), {
      target: { value: 'Silver hair, scar over left eyebrow' },
    });
    fireEvent.change(screen.getByLabelText('Backstory'), {
      target: { value: 'Former guild cartographer' },
    });
    expect(getDoc().bio).toEqual({
      appearance: 'Silver hair, scar over left eyebrow',
      backstory: 'Former guild cartographer',
    });
    expect(screen.getByText('2 of 6 filled')).toBeTruthy();

    // Clearing all fields removes `bio` cleanly.
    fireEvent.change(screen.getByLabelText('Appearance'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Backstory'), { target: { value: '   ' } });
    expect(getDoc().bio).toBeUndefined();
  });

  it('adds, cross-filter resets, filters, and deletes Campaign log entries with confirmation and focus recovery', async () => {
    const { getDoc } = renderFeatures();
    openDisclosure('Campaign log');

    // Add a Session entry.
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Session 1: Arrival in Barovia' },
    });
    fireEvent.change(screen.getByLabelText('Details (optional)'), {
      target: { value: 'Met Ismark at the tavern.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));

    // Add an NPC entry.
    fireEvent.click(screen.getByRole('button', { name: 'NPC' }));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Madam Eva' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));

    expect(getDoc().campaignLog).toHaveLength(2);
    expect(screen.getByText('2 entries')).toBeTruthy();
    expect(screen.getByText('Session 1: Arrival in Barovia')).toBeTruthy();
    expect(screen.getByText('Madam Eva')).toBeTruthy();
    // Populated log has zero nameless controls.
    expect(namelessControls()).toEqual([]);

    // Filter to NPC only, then add a Quest entry: filter resets to All so the new entry is visible.
    fireEvent.click(screen.getByRole('button', { name: 'NPC, 1' }));
    expect(screen.getByText('Madam Eva')).toBeTruthy();
    expect(screen.queryByText('Session 1: Arrival in Barovia')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Quest' }));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Find the Sunsword' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
    expect(screen.getByText('Find the Sunsword')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'All, 3', pressed: true })).toBeTruthy();

    // Canceling deletion keeps the entry untouched.
    dialogs.askConfirm.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Find the Sunsword' }));
    await waitFor(() => expect(dialogs.askConfirm).toHaveBeenCalledOnce());
    expect(getDoc().campaignLog).toHaveLength(3);

    // Confirming deletion removes the entry and moves focus to the next entry's delete button.
    dialogs.askConfirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Find the Sunsword' }));
    await waitFor(() => expect(getDoc().campaignLog).toHaveLength(2));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete Madam Eva' })),
    );

    // Filter to NPC and delete the only NPC entry -> focus returns to Title input.
    fireEvent.click(screen.getByRole('button', { name: 'NPC, 1' }));
    dialogs.askConfirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Madam Eva' }));
    await waitFor(() => expect(getDoc().campaignLog).toHaveLength(1));
    expect(screen.getByText('No entries of this type yet.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Title')));

    // Delete the final remaining entry -> resets filter cleanly and deletes campaignLog.
    fireEvent.click(screen.getByRole('button', { name: 'All, 1' }));
    dialogs.askConfirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Session 1: Arrival in Barovia' }));
    await waitFor(() => expect(getDoc().campaignLog).toBeUndefined());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Title')));
  });

  it('defensively ignores malformed bio fields and malformed campaignLog entries', () => {
    const malformedBio = { appearance: 42, unknownJunk: 'keep-me-out', bonds: 'Oath' } as unknown;
    const malformedLog = [
      null,
      {
        id: 'proto',
        kind: '__proto__',
        title: 'Prototype attack',
        createdAt: '2026-01-01T00:00:00Z',
      },
      { id: 'notitle', kind: 'npc', title: 123, createdAt: '2026-01-01T00:00:00Z' },
      { id: 'good-1', kind: 'npc', title: 'Ismark', createdAt: '2026-05-15T12:00:00Z' },
    ] as unknown;

    const { getDoc } = renderFeatures({
      bio: malformedBio as CharacterDoc['bio'],
      campaignLog: malformedLog as CharacterDoc['campaignLog'],
    });

    openDisclosure('Character bio');
    openDisclosure('Campaign log');
    expect(namelessControls()).toEqual([]);

    // Non-string bio value renders empty, valid string renders intact, and clearing strips junk keys.
    expect((screen.getByLabelText('Appearance') as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText('Bonds') as HTMLTextAreaElement).value).toBe('Oath');
    expect(screen.getByText('1 of 6 filled')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bonds'), { target: { value: '' } });
    expect(getDoc().bio).toBeUndefined();

    // Only the valid log entry is rendered, including its year.
    expect(screen.getByText('1 entry')).toBeTruthy();
    expect(screen.getByText('Ismark')).toBeTruthy();
    expect(screen.getByText(/2026/)).toBeTruthy();
    expect(screen.queryByText('Prototype attack')).toBeNull();
  });
});
