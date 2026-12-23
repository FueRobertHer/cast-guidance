// @vitest-environment jsdom
// The Spells tab's side of PlayTab.otherNames.test.tsx: a grant written under a
// spell's other name (the free rules' "Grip" for the book's "Mott's Grip")
// shows the entry's name, but its removal, its charges and its free use match on
// the one it was written with.
import 'fake-indexeddb/auto';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterDoc, DataEntity } from '@/engine/types';
import {
  castHeld,
  castTiles,
  classEntry,
  renderSheet,
  resetSheetHarness,
  sorcerer,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';

vi.mock('@/data5e/loader', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

afterEach(resetSheetHarness);

const grip: DataEntity = {
  name: "Mott's Grip",
  srd52: 'Grip',
  source: 'TST',
  level: 1,
  school: 'E',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  entries: ['Grips.'],
};

const worn = (name: string): CharacterDoc['equipment'] => [
  { id: 'e0', ref: { name, source: 'TST' }, qty: 1, equipped: true, attuned: false },
];

const main = () => within(screen.getByRole('main'));

describe('a granted spell written under its other name, on Spells', () => {
  it.each(['long', 'will', 'slots'] as const)('comes off when added (%s)', async (uses) => {
    const doc = uses === 'slots' ? sorcerer() : testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.addedSpells = [{ spell: { name: 'Grip', source: 'TST' }, ability: 'wis', uses }];
    const h = await renderSheet(doc, { extra: { spell: [grip] } });
    await h.tab('Spells');
    fireEvent.click(await main().findByRole('button', { name: "Mott's Grip" }));
    const rules = await screen.findByRole('dialog');
    fireEvent.click(await within(rules).findByRole('button', { name: /^Remove/ }));
    await waitFor(async () => expect((await h.saved()).addedSpells).toBeUndefined());
  });

  it("casts from its item's charges", async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.equipment = worn('Grip Wand');
    const wand: DataEntity = {
      name: 'Grip Wand',
      source: 'TST',
      type: 'WD',
      rarity: 'rare',
      charges: 5,
      recharge: 'dawn',
      rechargeAmount: 5,
      attachedSpells: { charges: { '1': ['grip|tst'] } },
      entries: ['A wand.'],
    };
    const h = await renderSheet(doc, { extra: { spell: [grip], item: [wand] } });
    await h.tab('Spells');
    fireEvent.click(await main().findByRole('button', { name: /^Cast Mott's Grip/ }));
    expect(castTiles()).toContain('1st level from Grip Wand, 1 charge');
    castHeld('1st level from Grip Wand');
    await waitFor(async () =>
      expect((await h.saved()).play.resources).toMatchObject([{ used: 1 }]),
    );
  });

  it('shows as running where its concentration was kept under that name', async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.addedSpells = [{ spell: { name: 'Grip', source: 'TST' }, ability: 'wis', uses: 'long' }];
    doc.play.concentratingOn = { label: 'Grip', level: 1 };
    const h = await renderSheet(doc, { extra: { spell: [grip] } });
    await h.tab('Spells');
    expect(
      await main().findByRole('button', { name: "End concentration on Mott's Grip" }),
    ).toBeTruthy();
  });

  it.each(['Grip', "Mott's Grip"])('is one row where the class picked %s too', async (name) => {
    const doc = sorcerer();
    const picked = { name, source: 'TST' };
    doc.spellcasting = { 'sorcerer|tst': { known: [picked], prepared: [picked] } };
    doc.equipment = worn('Grip Charm');
    const charm: DataEntity = {
      name: 'Grip Charm',
      source: 'TST',
      type: 'RG',
      rarity: 'rare',
      entries: ['A charm.'],
      additionalSpells: [{ ability: 'cha', prepared: { _: ['grip|tst'] } }],
    };
    const h = await renderSheet(doc, { extra: { spell: [grip], item: [charm] } });
    await h.tab('Spells');
    await main().findByRole('button', { name: "Mott's Grip" });
    expect(main().getAllByRole('button', { name: /^(Mott's )?Grip$/ })).toHaveLength(1);
  });

  it('shows a class pick saved under that name as running, cast from its grant', async () => {
    const doc = sorcerer();
    const picked = { name: 'Grip', source: 'TST' };
    doc.spellcasting = { 'sorcerer|tst': { known: [picked], prepared: [picked] } };
    doc.play.concentratingOn = { label: "Mott's Grip", level: 1 };
    const h = await renderSheet(doc, { extra: { spell: [grip] } });
    await h.tab('Spells');
    expect(await main().findByRole('button', { name: 'End concentration on Grip' })).toBeTruthy();
  });

  it('offers its free use beside the slots', async () => {
    const doc = sorcerer();
    doc.equipment = worn('Grip Charm');
    const charm: DataEntity = {
      name: 'Grip Charm',
      source: 'TST',
      type: 'RG',
      rarity: 'rare',
      entries: ['A charm.'],
      additionalSpells: [
        {
          ability: 'cha',
          prepared: { _: ['grip|tst'] },
          innate: { _: { daily: { '1': ['grip|tst'] } } },
        },
      ],
    };
    const h = await renderSheet(doc, { extra: { spell: [grip], item: [charm] } });
    await h.tab('Spells');
    const [cast] = await main().findAllByRole('button', { name: /^Cast Mott's Grip/ });
    if (cast === undefined) throw new Error('no cast');
    fireEvent.click(cast);
    expect(castTiles()).toContain('1st level slot, 4 left');
    expect(castTiles()).toContain('1st level, Grip Charm, 1 left');
  });
});
