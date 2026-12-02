// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { namelessControls } from '../../../../tests-fixtures/a11y';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as FeaturesTab } from './FeaturesTab';

afterEach(cleanup);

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

describe('FeaturesTab bio, campaign log, and notes', () => {
  it('saves and cleans structured Character bio fields alongside freeform notes', () => {
    const { getDoc } = renderFeatures({ notes: 'Existing freeform note' });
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

  it('adds, filters, and deletes structured Campaign log entries', () => {
    const { getDoc } = renderFeatures();

    // Add a Session entry.
    fireEvent.change(screen.getByLabelText('Log entry title'), {
      target: { value: 'Session 1: Arrival in Barovia' },
    });
    fireEvent.change(screen.getByLabelText('Log entry details'), {
      target: { value: 'Met Ismark at the tavern.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));

    // Add an NPC entry.
    fireEvent.click(screen.getByRole('button', { name: 'NPC' }));
    fireEvent.change(screen.getByLabelText('Log entry title'), {
      target: { value: 'Madam Eva' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));

    expect(getDoc().campaignLog).toHaveLength(2);
    expect(screen.getByText('2 entries')).toBeTruthy();
    expect(screen.getByText('Session 1: Arrival in Barovia')).toBeTruthy();
    expect(screen.getByText('Madam Eva')).toBeTruthy();

    // Filter to NPC only.
    fireEvent.click(screen.getByRole('button', { name: 'NPC, 1' }));
    expect(screen.getByText('Madam Eva')).toBeTruthy();
    expect(screen.queryByText('Session 1: Arrival in Barovia')).toBeNull();

    // Delete the NPC entry.
    fireEvent.click(screen.getByRole('button', { name: 'Delete Madam Eva' }));
    expect(getDoc().campaignLog).toHaveLength(1);
    expect(screen.getByText('No entries of this type yet.')).toBeTruthy();
  });
});
