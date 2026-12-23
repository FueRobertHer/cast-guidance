// @vitest-environment jsdom
// A spell is found by its other name too (`otherNames` in normalize.ts): the
// book's "Mott's Grip" is the free rules' "Grip". A grant keeps the name it was
// written with, and its charges, its free use and its removal match on that name,
// while its row shows the entry's.
import 'fake-indexeddb/auto';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataEntity } from '@/engine/types';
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

const row = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-grant-row]');
  if (found === null) throw new Error('no granted spell');
  return found;
};

describe('a granted spell written under its other name', () => {
  it("casts from its item's charges", async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.equipment = [
      {
        id: 'e0',
        ref: { name: 'Grip Wand', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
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
    fireEvent.click(within(row()).getByRole('button', { name: "Cast Mott's Grip" }));
    expect(castTiles()).toContain('1st level from Grip Wand, 1 charge');
    castHeld('1st level from Grip Wand');
    await waitFor(async () =>
      expect((await h.saved()).play.resources).toMatchObject([{ used: 1 }]),
    );
  });

  it('comes off when it was added by hand', async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.addedSpells = [{ spell: { name: 'Grip', source: 'TST' }, ability: 'wis', uses: 'long' }];
    const h = await renderSheet(doc, { extra: { spell: [grip] } });
    fireEvent.click(within(row()).getByRole('button', { name: "Mott's Grip" }));
    const rules = await screen.findByRole('dialog');
    fireEvent.click(await within(rules).findByRole('button', { name: /^Remove/ }));
    await waitFor(async () => expect((await h.saved()).addedSpells).toBeUndefined());
  });

  it('offers its free use', async () => {
    const doc = sorcerer();
    doc.equipment = [
      {
        id: 'e0',
        ref: { name: 'Grip Charm', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    const charm: DataEntity = {
      name: 'Grip Charm',
      source: 'TST',
      type: 'RG',
      rarity: 'rare',
      entries: ['A charm.'],
      additionalSpells: [{ ability: 'cha', prepared: { _: { daily: { '1': ['grip|tst'] } } } }],
    };
    await renderSheet(doc, { extra: { spell: [grip], item: [charm] } });
    fireEvent.click(within(row()).getByRole('button', { name: /^Cast Mott's Grip/ }));
    expect(castTiles()).toContain('1st level, Grip Charm, 1 left');
  });
});
