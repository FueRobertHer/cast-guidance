// @vitest-environment jsdom
// Under the free rules, a character built on a class, subclass, species,
// background or feat they leave out opens to a locked card. The roster says
// so where its numbers would be, and derives none for it.
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeDataset } from '@/data5e/normalize';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { dataStatusStore } from '@/stores/dataStatus';

const live = vi.hoisted(() => ({ characters: [] as unknown[], registry: null as unknown }));

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: () => ({ characters: live.characters, errors: [] }),
}));
vi.mock('@/data5e/hooks', () => ({
  useRegistryState: () => ({ registry: live.registry, status: 'ready' }),
}));
vi.mock('@/db/characterRepo', () => ({ characterRepo: {} }));
vi.mock('@/db/homebrewRepo', () => ({ homebrewRepo: {} }));

import { Component as CharacterListPage, NEEDS_ALL_GAME_DATA } from './CharacterListPage';

const RELEASE = new Map<string, unknown>([
  [
    'class/class-wizard.json',
    {
      class: [
        {
          name: 'Wizard',
          source: 'PHB',
          srd: true,
          hd: { number: 1, faces: 6 },
          proficiency: ['int', 'wis'],
        },
      ],
      subclass: [
        {
          name: 'Bladesinging',
          shortName: 'Bladesinging',
          source: 'TCE',
          className: 'Wizard',
          classSource: 'PHB',
        },
      ],
    },
  ],
]);

function wizard(id: string, name: string, edit: (d: CharacterDoc) => void = () => undefined) {
  const doc = newCharacterDoc(id, name, 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 };
  doc.classes = [{ ref: { name: 'Wizard', source: 'PHB' }, levels: 1, hp: ['avg'] }];
  doc.play.currentHp = 5;
  edit(doc);
  return doc;
}

afterEach(() => {
  cleanup();
  live.characters = [];
  dataStatusStore.setState({ phase: 'idle' });
});

function renderRoster(scope: 'srd' | 'full') {
  live.registry = normalizeDataset(RELEASE, { scope });
  live.characters = [
    wizard('blade', 'Blade', (d) => {
      d.classes = [
        {
          ref: { name: 'Wizard', source: 'PHB' },
          subclass: { name: 'Bladesinging', source: 'TCE' },
          levels: 1,
          hp: ['avg'],
        },
      ];
    }),
    wizard('plain', 'Plain'),
  ];
  dataStatusStore.setState({ phase: 'done' });
  render(
    <RouterProvider router={createMemoryRouter([{ path: '/', element: <CharacterListPage /> }])} />,
  );
}

/** A character's card: the link to its sheet, which the tag is part of. */
const card = (name: string) => screen.getByText(name).closest('a') as HTMLElement;

describe('the roster under the free rules', () => {
  it('tags a character built outside them, with no numbers, and leaves the others be', () => {
    renderRoster('srd');
    expect(within(card('Blade')).getByText(NEEDS_ALL_GAME_DATA)).toBeTruthy();
    expect(within(card('Blade')).queryByText(/ HP$/)).toBeNull();
    expect(within(card('Plain')).queryByText(NEEDS_ALL_GAME_DATA)).toBeNull();
    expect(within(card('Plain')).getByText('5 / 8 HP')).toBeTruthy();
  });

  it('tags no one under all game data', () => {
    renderRoster('full');
    expect(screen.queryByText(NEEDS_ALL_GAME_DATA)).toBeNull();
    expect(screen.getAllByText(/^\d+ \/ \d+ HP$/)).toHaveLength(2);
  });
});
