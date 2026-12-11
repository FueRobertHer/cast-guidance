// @vitest-environment jsdom
// A spell the free rules leave out is on the device but out of reach: its row
// keeps the name it was saved under and says why, and nothing waits for a
// download that would not bring it.
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type EntityRef, newCharacterDoc } from '@/engine/types';
import { makeTestContext } from '../../../tests-fixtures/testWorld';
import { YourSpells } from './YourSpells';

const requested = vi.hoisted(() => [] as Array<string | undefined>);

/** The test world with Guidance on the free rules' shelf. */
const registry = () => {
  const ctx = makeTestContext();
  const hidden = (type: string, name: string) => type === 'spell' && name === 'Guidance';
  return {
    get: (type: string, name: string, source?: string) =>
      hidden(type, name) ? undefined : ctx.get(type, name, source),
    byType: (type: string) => ctx.byType(type).filter((e) => !hidden(type, String(e.name))),
    isShelved: hidden,
  };
};

vi.mock('@/data5e/hooks', () => ({
  useRegistry: () => registry(),
  useRegistryRefreshing: () => false,
  useTypePacks: (type: string | undefined) => {
    requested.push(type);
    return { status: 'ready', error: null, offline: false, retry: () => undefined };
  },
}));

function renderCaster(known: EntityRef[]) {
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
  doc.spellcasting = { 'sorcerer|tst': { known, prepared: known } };
  const sheet = deriveSheet(doc, makeTestContext());
  const router = createMemoryRouter([
    { path: '/', element: <YourSpells doc={doc} sheet={sheet} update={() => undefined} /> },
  ]);
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  requested.length = 0;
});

describe('a known spell the free rules leave out', () => {
  it('keeps its saved name with a tag, and asks for no download', () => {
    renderCaster([{ name: 'Guidance', source: 'TST' }]);
    expect(screen.getByRole('button', { name: 'Guidance' })).toBeTruthy();
    expect(screen.getAllByText('Not in the free rules')).toHaveLength(1);
    expect(requested.at(-1)).toBeUndefined();
    expect(screen.queryByRole('heading', { name: 'Waiting for spell details' })).toBeNull();
  });

  it('tags no spell the free rules hold, nor one no file holds', () => {
    renderCaster([{ name: 'Forgotten Word', source: 'HB' }]);
    expect(screen.queryByText('Not in the free rules')).toBeNull();
    expect(requested.at(-1)).toBe('spell');
  });
});
