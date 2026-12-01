// @vitest-environment jsdom
// The spells a later book adds to a class's list (the lookup's `classVariant`:
// Xanathar's additions to the Artificer's) join it only when the character's
// optional class features rule is on, and a spell known from it stays on the
// sheet, marked, once the rule is off.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type DerivedSheet, newCharacterDoc, type SpellcastingBlock } from '@/engine/types';
import { SpellManager } from './SpellManager';

const ENTITIES: Record<string, Record<string, unknown>[]> = {
  spell: [
    { name: 'Cure Wounds', source: 'PHB', level: 1 },
    { name: 'Absorb Elements', source: 'XGE', level: 1 },
    { name: 'Shield', source: 'PHB', level: 1 },
  ],
  class: [
    { name: 'Artificer', source: 'TCE' },
    { name: 'Sorcerer', source: 'PHB' },
  ],
};

vi.mock('@/data5e/hooks', () => ({
  useTypePacks: () => ({
    status: 'ready',
    error: null,
    offline: false,
    retry: () => undefined,
    repair: () => undefined,
  }),
  useRegistry: () => ({
    get: (type: string, name: string, source?: string) =>
      (ENTITIES[type] ?? []).find(
        (s) =>
          String(s.name).toLowerCase() === name.toLowerCase() &&
          (source === undefined || String(s.source).toLowerCase() === source.toLowerCase()),
      ),
    byType: (type: string) => ENTITIES[type] ?? [],
  }),
}));
const read = vi.hoisted(() => ({ fails: false }));
vi.mock('@/data5e/spellLookup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data5e/spellLookup')>()),
  getSpellClassLookup: () =>
    read.fails
      ? Promise.reject(new Error('IndexedDB refused the read'))
      : Promise.resolve({
          phb: { 'cure wounds': { class: { TCE: { Artificer: true } } } },
          xge: {
            'absorb elements': {
              classVariant: { TCE: { Artificer: { definedInSources: ['XGE'] } } },
            },
          },
        }),
}));
vi.mock('@/data5e/sourceFilter', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data5e/sourceFilter')>();
  return { ...real, useSourcePolicy: () => real.ALLOW_ALL };
});

afterEach(() => {
  cleanup();
  read.fails = false;
});

function renderArtificer(
  rule: boolean,
  known: string[] = [],
  as: Pick<SpellcastingBlock, 'className' | 'expanded'> = { className: 'Artificer' },
) {
  const doc = newCharacterDoc('c1', 'Tinker', 't');
  doc.classes = [{ ref: { name: 'Artificer', source: 'TCE' }, levels: 1, hp: [] }];
  if (rule) doc.optionalClassFeatures = true;
  const classUid = as.className === 'Artificer' ? 'artificer|tce' : 'sorcerer|phb';
  doc.spellcasting = {
    [classUid]: {
      known: known.map((name) => ({ name, source: name === 'Absorb Elements' ? 'XGE' : 'PHB' })),
      prepared: [],
    },
  };
  const block = {
    classUid,
    ...as,
    ability: 'int',
    mode: 'known',
    saveDc: { value: 13 },
    attackMod: { value: 5 },
    slots: [2],
  } as SpellcastingBlock;
  const sheet = {
    spellcasting: [block],
    grantedSpells: [],
    totalLevel: 1,
    resources: [],
  } as unknown as DerivedSheet;
  render(
    <MemoryRouter>
      <SpellManager doc={doc} sheet={sheet} update={vi.fn()} />
    </MemoryRouter>,
  );
}

/** The row a spell's name opens, to read its badges. */
const rowOf = (name: string) => screen.getByText(name).closest('div.flex') as HTMLElement;

describe("SpellManager with the spells a later book adds to a class's list", () => {
  it('offers them only with the optional class features rule on', async () => {
    renderArtificer(false);
    await waitFor(() => expect(screen.queryByText('Cure Wounds')).not.toBeNull());
    expect(screen.queryByText('Absorb Elements')).toBeNull();
    cleanup();

    renderArtificer(true);
    await waitFor(() => expect(screen.queryByText('Absorb Elements')).not.toBeNull());
    expect(screen.queryByText('Cure Wounds')).not.toBeNull();
    expect(screen.queryByText('Shield')).toBeNull();
    expect(within(rowOf('Absorb Elements')).queryByText('Off list')).toBeNull();
  });

  it("reads them on another class's list an expanded list draws from", async () => {
    const divineSoul = {
      className: 'Sorcerer',
      expanded: [{ from: 'Divine Soul', spells: [], filters: ['level=1|class=Artificer'] }],
    };
    renderArtificer(false, [], divineSoul);
    await waitFor(() => expect(screen.queryByText('Cure Wounds')).not.toBeNull());
    expect(screen.queryByText('Absorb Elements')).toBeNull();
    cleanup();

    renderArtificer(true, [], divineSoul);
    await waitFor(() => expect(screen.queryByText('Absorb Elements')).not.toBeNull());
    expect(within(rowOf('Absorb Elements')).getByText('Divine Soul')).toBeTruthy();
  });

  it('keeps a spell known from them, marked, once the rule is off', async () => {
    renderArtificer(false, ['Absorb Elements', 'Cure Wounds']);
    await waitFor(() => expect(screen.queryByText('Absorb Elements')).not.toBeNull());
    expect(within(rowOf('Absorb Elements')).getByText('Off list').title).toBe(
      'Not on your Artificer list now',
    );
    expect(within(rowOf('Cure Wounds')).queryByText('Off list')).toBeNull();
    expect(screen.queryByText('Shield')).toBeNull();
  });

  it('marks nothing off a list while the class lists could not be read', async () => {
    read.fails = true;
    renderArtificer(false, ['Cure Wounds']);
    await waitFor(() => expect(screen.queryByText('Cure Wounds')).not.toBeNull());
    expect(screen.queryByText('Off list')).toBeNull();
  });
});
