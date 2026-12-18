// @vitest-environment jsdom
import 'fake-indexeddb/auto';
/**
 * The free rules note under + Effect: not on the sheet's first view, where
 * nothing is searched yet, but under whatever a search finds (effects, a
 * "nothing called", or conditions alone), since that is where a player looks
 * for an entry the free rules leave out.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SCOPE_KEY } from '@/data5e/contentScopeSetting';
import { db } from '@/db/db';
import { type CharacterDoc, type DerivedSheet, newCharacterDoc } from '@/engine/types';
import type { DocUpdater } from '@/stores/characterSession';
import { FREE_RULES_NOTE } from '@/ui/gameContent';
import { ConditionStrip } from './ConditionStrip';

vi.mock('@/data5e/hooks', () => ({ useRegistry: () => ({ byType: () => [] }) }));

beforeAll(async () => {
  // The search is a lazy chunk, loaded here so a cold transform cannot
  // outlast a findBy wait.
  await import('./EffectFinder');
  // vaul asks for matchMedia, which jsdom does not have.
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

beforeEach(async () => {
  await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'srd' } });
});

afterEach(async () => {
  cleanup();
  await db.settings.clear();
});

const sheet = {
  conditionImmunities: [],
  maxHp: { value: 20, base: 20, parts: [], overridden: false },
  attacks: [],
  actions: [],
  grantedSpells: [],
} as unknown as DerivedSheet;

function Harness() {
  const [doc, setDoc] = useState(() => newCharacterDoc('c1', 'Hero', 't'));
  const update = ((recipe: (draft: CharacterDoc) => void) =>
    setDoc((current) => {
      const next = structuredClone(current);
      recipe(next);
      return next;
    })) as DocUpdater;
  return <ConditionStrip doc={doc} sheet={sheet} update={update} tab="" />;
}

type Scope = ReturnType<typeof within>;
const type = (picker: Scope, words: string) =>
  fireEvent.change(picker.getByRole('searchbox', { name: 'Search effects' }), {
    target: { value: words },
  });
/** `a` comes before `b` in the page. */
const precedes = (a: Element, b: Element) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('the free rules note under + Effect', () => {
  it('follows every search, under what it found and over Describe, and leaves the first view', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Add an effect' }));
    const picker = within(await screen.findByRole('dialog', { name: 'Effects' }));

    // Effects found: under them.
    type(picker, 'haste');
    const note = await picker.findByText(FREE_RULES_NOTE);
    const found = picker.getByRole('list', { name: 'Effects found' });
    expect(precedes(found, note)).toBe(true);
    expect(precedes(note, picker.getByRole('button', { name: 'Describe “haste”' }))).toBe(true);

    // Nothing found: under the line that says so.
    type(picker, 'zzz');
    expect(
      precedes(
        picker.getByText('Nothing called “zzz” that can land on Hero.'),
        picker.getByText(FREE_RULES_NOTE),
      ),
    ).toBe(true);

    // Conditions alone: under them.
    type(picker, 'deafen');
    expect(
      precedes(
        picker.getByRole('group', { name: 'Conditions' }),
        await picker.findByText(FREE_RULES_NOTE),
      ),
    ).toBe(true);

    // The scope is read (the note showed), so its absence here is the design.
    type(picker, '');
    await picker.findByRole('heading', { name: 'Helping you' });
    expect(picker.queryByText(FREE_RULES_NOTE)).toBeNull();
  });
});
