// @vitest-environment jsdom
// A class that prepares its spells casts only those, and a wizard's
// unprepared spellbook rituals as rituals with no slot (the 2026-11-21 review,
// top 6 and 11). Play leaves the rest to Spells, where each is a tap from
// preparing, and Unprepare sits under a prepared spell's rules.
import 'fake-indexeddb/auto';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataEntity } from '@/engine/types';
import {
  castHeld,
  castNote,
  castTiles,
  classEntry,
  concentratingOn,
  HARNESS_TIMEOUT,
  left,
  playSpellRows,
  renderSheet,
  resetSheetHarness,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';

vi.mock('@/data5e/loader', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

vi.setConfig({ testTimeout: HARNESS_TIMEOUT });

afterEach(resetSheetHarness);

const ref = (name: string) => ({ name, source: 'TST' });

/** A dice-free ritual that concentrates, so it casts from its Cast button. */
const senseMagic: DataEntity = {
  name: 'Sense Magic',
  source: 'TST',
  level: 1,
  school: 'D',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
  meta: { ritual: true },
  entries: ['You sense magic nearby.'],
};

/** The test world's Mage as a wizard: a spellbook, and Ritual Casting in its Spellcasting. */
const world = {
  spell: [senseMagic],
  class: [
    {
      name: 'Mage',
      source: 'TST',
      hd: { number: 1, faces: 6 },
      proficiency: ['int', 'wis'],
      casterProgression: 'full',
      spellcastingAbility: 'int',
      cantripProgression: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
      preparedSpells: '<$level$> + <$int_mod$>',
      spellsKnownProgressionFixed: [6, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
      classFeatures: ['Spellcasting|Mage|TST|1'],
    },
  ],
  classFeature: [
    {
      name: 'Spellcasting',
      source: 'TST',
      className: 'Mage',
      classSource: 'TST',
      level: 1,
      entries: [
        'You cast spells.',
        { type: 'entries', name: 'Ritual Casting', entries: ['From your spellbook.'] },
      ],
    },
  ],
} satisfies Record<string, DataEntity[]>;

/**
 * A level 3 wizard with Guidance known, Searing Bolt prepared, and Quick Bolt
 * and Sense Magic only in the book.
 */
function wizard() {
  const doc = testCharacter('Lyra', [classEntry('Mage', 3)], { int: 16 });
  doc.spellcasting = {
    'mage|tst': {
      known: [ref('Guidance'), ref('Searing Bolt'), ref('Quick Bolt'), ref('Sense Magic')],
      prepared: [ref('Searing Bolt')],
    },
  };
  return doc;
}

describe('a wizard’s spellbook on Play', () => {
  it('casts what is prepared and the unprepared ritual, and leaves the rest to Spells', async () => {
    const sheet = await renderSheet(wizard(), { extra: world });

    // A cantrip is never prepared, and always cast.
    expect(screen.getByRole('button', { name: 'Cast Guidance' })).toBeTruthy();
    // A prepared spell is one plain row; the unprepared ritual says "Ritual
    // only" after its mark, its title muted (DS-001 SpellRow, "On Play").
    const [bolt, ...moreBolts] = playSpellRows('Searing Bolt');
    expect(moreBolts).toEqual([]);
    expect(within(bolt as HTMLElement).queryByRole('img', { name: /^Ritual/ })).toBeNull();
    const [sense, ...moreSense] = playSpellRows('Sense Magic');
    expect(moreSense).toEqual([]);
    expect(within(sense as HTMLElement).getByRole('img', { name: 'Ritual only' })).toBeTruthy();
    expect(
      within(sense as HTMLElement).getByRole('button', { name: 'Sense Magic' }).className,
    ).toContain('text-ink-muted');
    // A ritual takes 10 minutes longer, so no slice of the turn: its rail
    // stays empty, where the prepared bolt's shows its action (owner, 2026-12-09).
    expect(sense?.querySelector('[data-mark-rail]')?.childElementCount).toBe(0);
    expect(
      within(bolt?.querySelector('[data-mark-rail]') as HTMLElement).getByRole('img', {
        name: 'Action',
      }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Quick Bolt/ })).toBeNull();
    expect(screen.getByText(/1 more not prepared\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Prepare on Spells' }).getAttribute('href')).toBe(
      `/c/${sheet.doc.id}/spells`,
    );
  });

  it('casts the unprepared ritual as a ritual alone: no slot and no slice of the turn', async () => {
    const sheet = await renderSheet(wizard(), { extra: world });
    const slots = left('Level 1 slot');

    fireEvent.click(screen.getByRole('button', { name: 'Cast Sense Magic' }));
    expect(castTiles()).toEqual(['Ritual · level 1, no slot']);
    expect(castNote()).toBe('As a ritual: no slot, and it takes 10 minutes longer to cast.');
    castHeld();

    expect(left('Level 1 slot')).toBe(slots);
    expect(concentratingOn()).toBe('Sense Magic');
    const saved = await sheet.saved();
    expect(saved.play.turn?.action ?? false).toBe(false);
    expect((await sheet.history())[0]).toBe('Cast Sense Magic (ritual)');
  });
});

describe('a prepared ritual on Play', () => {
  it('offers a prepared ritual its slots and the ritual on Play too', async () => {
    const doc = wizard();
    doc.spellcasting['mage|tst']?.prepared.push(ref('Sense Magic'));
    await renderSheet(doc, { extra: world });

    // The ritual mark alone, its title not muted: it casts with slots too.
    const [row, ...more] = playSpellRows('Sense Magic');
    expect(more).toEqual([]);
    expect(within(row as HTMLElement).getByRole('img', { name: 'Ritual' })).toBeTruthy();
    expect(within(row as HTMLElement).queryByRole('img', { name: 'Ritual only' })).toBeNull();
    // Prepared, it casts with a slot in its own action too, so the rail shows it.
    expect(
      within(row?.querySelector('[data-mark-rail]') as HTMLElement).getByRole('img', {
        name: 'Action',
      }),
    ).toBeTruthy();
    expect(
      within(row as HTMLElement).getByRole('button', { name: 'Sense Magic' }).className,
    ).not.toContain('text-ink-muted');

    fireEvent.click(screen.getByRole('button', { name: 'Cast Sense Magic' }));
    expect(castTiles()[0]).toMatch(/^1st level slot/);
    expect(castTiles().at(-1)).toBe('Ritual · level 1, no slot');
  });

  it('marks a ritual a grant keeps prepared, under Innate & granted spells (plan PR 11a)', async () => {
    const doc = wizard();
    // Sense Magic from a worn circlet alone, not the book.
    const book = doc.spellcasting['mage|tst'];
    if (book !== undefined) book.known = book.known.filter((s) => s.name !== 'Sense Magic');
    doc.equipment = [
      { id: 'c1', ref: ref('Seer Circlet'), qty: 1, equipped: true, attuned: false },
    ];
    const circlet: DataEntity = {
      name: 'Seer Circlet',
      source: 'TST',
      type: 'OTH',
      rarity: 'rare',
      additionalSpells: [{ ability: 'int', prepared: { '1': ['sense magic|tst'] } }],
      entries: ['A circlet that keeps a rite in mind.'],
    };
    await renderSheet(doc, { extra: { ...world, item: [circlet] } });

    const row = screen
      .getAllByRole('button', { name: /^sense magic$/i })
      .map((b) => b.closest<HTMLElement>('[data-grant-row]'))
      .find((r) => r !== null);
    if (row === undefined || row === null) throw new Error('no granted row for Sense Magic');
    // Always prepared, so it casts with slots or as a ritual, as the class's would.
    expect(within(row).getByRole('img', { name: 'Ritual' })).toBeTruthy();
    expect(within(row).queryByRole('img', { name: 'Ritual only' })).toBeNull();
  });
});

describe('preparing on Spells', () => {
  it('prepares a spell from the row, and unprepares it under its rules', async () => {
    const sheet = await renderSheet(wizard(), { path: 'spells', extra: world });
    const fold = screen.getByText('Not prepared').closest('details');
    if (fold === null) throw new Error('no fold');

    // Not prepared, and no ritual: nothing to cast, only Prepare.
    expect(within(fold).queryByRole('button', { name: /Quick Bolt fire damage/ })).toBeNull();
    expect(within(fold).getByRole('button', { name: 'Cast Sense Magic' })).toBeTruthy();
    expect(within(fold).getByText('Ritual')).toBeTruthy();

    fireEvent.click(within(fold).getByRole('button', { name: 'Prepare Quick Bolt' }));
    expect((await sheet.saved()).spellcasting['mage|tst']?.prepared).toEqual([
      ref('Searing Bolt'),
      ref('Quick Bolt'),
    ]);
    expect((await sheet.history())[0]).toBe('Prepared Quick Bolt');
    expect(within(fold).queryByRole('button', { name: 'Prepare Quick Bolt' })).toBeNull();
    // Focus follows the row to its level, rather than falling to the page.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Quick Bolt' })),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Quick Bolt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Unprepare Quick Bolt' }));
    expect((await sheet.saved()).spellcasting['mage|tst']?.prepared).toEqual([ref('Searing Bolt')]);
    expect((await sheet.history())[0]).toBe('Unprepared Quick Bolt');
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^Not prepared/));
  });

  it('offers a prepared ritual its slots and the ritual', async () => {
    const doc = wizard();
    doc.spellcasting['mage|tst']?.prepared.push(ref('Sense Magic'));
    await renderSheet(doc, { path: 'spells', extra: world });

    fireEvent.click(screen.getByRole('button', { name: 'Cast Sense Magic' }));
    expect(castTiles().at(-1)).toBe('Ritual · level 1, no slot');
    expect(castTiles()[0]).toMatch(/^1st level slot/);
  });
});
