// @vitest-environment jsdom
// Play's granted spells and Resources through the real sheet (plan PR 11a): a
// spell's own pool is spent and given back on its row, and Resources lists it
// no more; a pool two spells share, or an item's charges, stays in Resources.
// A point pool's number opens a sheet to type what is left.
import 'fake-indexeddb/auto';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataEntity } from '@/engine/types';
import {
  classEntry,
  grantedSpell,
  pips,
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

/** A worn item that grants `daily` spells, as 5etools writes them. */
const charm = (name: string, daily: Record<string, string[]>): DataEntity => ({
  name,
  source: 'TST',
  type: 'RG',
  rarity: 'rare',
  additionalSpells: [{ ability: 'cha', innate: { _: { daily } } }],
  entries: [`${name}.`],
});
const wearing = (...names: string[]) =>
  names.map((name, i) => ({
    id: `e${i}`,
    ref: { name, source: 'TST' },
    qty: 1,
    equipped: true,
    attuned: false,
  }));

/** A concentration spell, and a ritual one, beside the world's own. */
const holdMote: DataEntity = {
  name: 'Hold Mote',
  source: 'TST',
  level: 1,
  school: 'E',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  entries: ['A mote holds a creature.'],
};
const moteRite: DataEntity = {
  name: 'Mote Rite',
  source: 'TST',
  level: 1,
  school: 'D',
  time: [{ number: 1, unit: 'minute' }],
  meta: { ritual: true },
  entries: ['A rite of motes.'],
};

/** A card's body, found by its fold button. */
function card(title: string): HTMLElement | null {
  const fold = screen.queryByRole('button', { name: new RegExp(`^${title}`), expanded: true });
  if (fold === null) return null;
  return document.getElementById(fold.getAttribute('aria-controls') ?? '');
}

describe('granted spells hold their own pool', () => {
  it("spends and gives back a spell's own use on its row, and Resources leaves it out", async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.equipment = wearing('Wand of Searing');
    const h = await renderSheet(doc);

    const granted = card('Innate & granted spells');
    if (granted === null) throw new Error('no granted spells card');
    expect(within(granted).getByRole('button', { name: 'Searing Bolt use 1' })).toBeTruthy();
    // One place on Play: the row's pips are the pool's only ones.
    expect(pips('Searing Bolt use')).toEqual(['available']);
    expect(grantedSpell('Searing Bolt').uses).toBe('1 of 1 per day');
    // The wand's use was the Warrior's only pool: no Resources card, not an empty one.
    expect(screen.queryByRole('button', { name: /^Resources/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Searing Bolt use 1' }));
    await waitFor(() => expect(pips('Searing Bolt use')).toEqual(['spent']));
    expect(grantedSpell('Searing Bolt').uses).toBe('0 of 1 per day');
    const key = (await h.saved()).play.resources[0]?.key ?? '';
    expect(key.startsWith('spell:')).toBe(true);
    expect((await h.saved()).play.resources).toEqual([{ key, used: 1 }]);

    // A spent pip gives the use back.
    fireEvent.click(screen.getByRole('button', { name: 'Searing Bolt use 1' }));
    await waitFor(() => expect(pips('Searing Bolt use')).toEqual(['available']));
    expect((await h.saved()).play.resources).toEqual([{ key, used: 0 }]);
  });

  it('keeps a pool two spells share in Resources, each row with its badge', async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.equipment = wearing('Twin Charm');
    await renderSheet(doc, {
      extra: { item: [charm('Twin Charm', { '1': ['searing bolt|tst', 'daze mote|tst'] })] },
    });

    const resources = card('Resources');
    if (resources === null) throw new Error('no Resources card');
    expect(
      within(resources).getAllByRole('button', { name: /^Searing Bolt, Daze Mote use/ }),
    ).toHaveLength(1);
    expect(grantedSpell('Searing Bolt').uses).toBe('1/1 per day');
    expect(grantedSpell('Daze Mote').uses).toBe('1/1 per day');
    const granted = card('Innate & granted spells');
    expect(within(granted as HTMLElement).queryAllByRole('button', { name: / use \d+$/ })).toEqual(
      [],
    );
  });

  it('is one row with the prepared grant only where a slot casts the spell', async () => {
    const kept = (name: string, spell: string): DataEntity => ({
      ...charm(name, {}),
      additionalSpells: [{ ability: 'cha', prepared: { _: { daily: { '1': [spell] } } } }],
    });
    // Slots to 3rd: they cast a 1st-level spell, and never a 5th-level one.
    const doc = sorcerer();
    doc.equipment = wearing('Mote Charm', 'Flame Charm');
    // Every 1st, 2nd and 3rd level slot spent: a level's slots count, left or not.
    doc.play.slotsSpent = [4, 3, 2, 0, 0, 0, 0, 0, 0];
    await renderSheet(doc, {
      extra: {
        item: [kept('Mote Charm', 'daze mote|tst'), kept('Flame Charm', 'flame strike|tst')],
      },
    });
    const rows = (name: string) =>
      screen.getAllByRole('button', { name }).filter((b) => b.closest('[data-grant-row]') !== null);
    expect(rows('Daze Mote')).toHaveLength(1);
    expect(rows('Flame Strike')).toHaveLength(2);
  });

  it('marks a granted row as a spell row is marked, a ritual only where its Cast offers one', async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 3)]);
    doc.equipment = wearing('Mote Charm');
    await renderSheet(doc, {
      extra: {
        spell: [holdMote, moteRite],
        item: [charm('Mote Charm', { '1e': ['quick bolt|tst', 'hold mote|tst', 'mote rite|tst'] })],
      },
    });
    const row = (name: string) => {
      const found = screen
        .getAllByRole('button', { name })
        .map((b) => b.closest<HTMLElement>('[data-grant-row]'))
        .find((r) => r !== null);
      if (found === undefined || found === null) throw new Error(`no row for ${name}`);
      return found;
    };
    // A bonus action's Triangle; the Brain on a concentration spell.
    expect(within(row('Quick Bolt')).getByRole('img', { name: 'Bonus action' })).toBeTruthy();
    expect(within(row('Hold Mote')).getByTitle('Concentration')).toBeTruthy();
    // An innate use is no ritual: its Cast spends the use. Its casting time says so.
    expect(within(row('Mote Rite')).queryByRole('img', { name: /Ritual/ })).toBeNull();
    expect(within(row('Mote Rite')).getByText('1 min')).toBeTruthy();
    // Where it comes from is under the name, with the ability it casts with.
    expect(within(row('Quick Bolt')).getByText('Mote Charm · CHA')).toBeTruthy();
  });
});

describe('Resources beside a row that holds its pool', () => {
  it('sums up, folded, only the pools it lists', async () => {
    const doc = sorcerer(13);
    doc.equipment = wearing('Wand of Searing');
    await renderSheet(doc);
    fireEvent.click(screen.getByRole('button', { name: /^Resources/, expanded: true }));
    const folded = screen.getByRole('button', { name: /^Resources/, expanded: false });
    // One pool, so it says how much of it: the wand's use is not counted here.
    expect(folded.textContent).toMatch(/13 of 13 \S/);
    expect(folded.textContent).not.toMatch(/with uses left/);
  });
});

describe("a point pool's exact amount", () => {
  it('rings its number as a control, not as a name that opens its rules', async () => {
    await renderSheet(sorcerer(13));
    const number = screen.getByRole('button', { name: /^13 \/ 13 .* left$/ });
    // The outlined control's 3:1 edge, not `line`, the decorative hairline.
    expect(number.className.split(' ')).toEqual(
      expect.arrayContaining(['ring', 'ring-line-strong', 'ring-inset']),
    );
    expect(number.className.split(' ')).not.toContain('ring-line');
    expect(number.className).not.toMatch(/decoration-dashed/);
  });

  it('opens from its number and sets what is left, held to the pool', async () => {
    const h = await renderSheet(sorcerer(13));
    const number = screen.getByRole('button', { name: /^13 \/ 13 .* left$/ });
    const label = (number.textContent ?? '').replace(/^13 \/ 13 /, '').replace(/ left$/, '');
    fireEvent.click(number);
    const sheet = await screen.findByRole('dialog', { name: label });
    const field = within(sheet).getByRole('textbox', { name: 'Left' });

    fireEvent.change(field, { target: { value: 'many' } });
    expect(within(sheet).getByRole('button', { name: 'Set' })).toHaveProperty('disabled', true);
    fireEvent.change(field, { target: { value: '99' } });
    expect(within(sheet).getByRole('button', { name: 'Set to 13 of 13' })).toBeTruthy();
    fireEvent.change(field, { target: { value: '5' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Set to 5 of 13' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: `5 / 13 ${label} left` })).toBeTruthy();
    const saved = (await h.saved()).play.resources;
    expect(saved.map((r) => r.used)).toEqual([8]);

    // Opened again, it starts from what is left now, and Close changes nothing.
    fireEvent.click(screen.getByRole('button', { name: `5 / 13 ${label} left` }));
    const again = await screen.findByRole('dialog', { name: label });
    expect(within(again).getByRole('textbox', { name: 'Left' })).toHaveProperty('value', '5');
    fireEvent.change(within(again).getByRole('textbox', { name: 'Left' }), {
      target: { value: '1' },
    });
    fireEvent.click(within(again).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await h.saved()).play.resources.map((r) => r.used)).toEqual([8]);
    // Closed with "1" typed, it opens again on what is left, not on that draft.
    fireEvent.click(screen.getByRole('button', { name: `5 / 13 ${label} left` }));
    const third = await screen.findByRole('dialog', { name: label });
    expect(within(third).getByRole('textbox', { name: 'Left' })).toHaveProperty('value', '5');
  });
});
