// @vitest-environment jsdom
// TEST-003: what a rest does to an open sheet. Each case taps the Play tab's
// own controls, lets the session save, and reads the next render: pips by
// their `data-state`, HP from the meter, hit dice from their button, the
// notice from the toast, and the history row the rest leaves behind.
import 'fake-indexeddb/auto';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataEntity } from '@/engine/types';
import { attackVolleyStore, startVolley } from '@/stores/attackVolley';
import { rollLogStore } from '@/stores/rollLog';
import { setAppTableRule } from '@/stores/tableRules';
import {
  classEntry,
  dialog,
  dismiss,
  hitDiceLeft,
  hp,
  left,
  notice,
  pips,
  renderSheet,
  resetSheetHarness,
  sorcerer,
  takeShortRest,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';

vi.mock('@/data5e/loader', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

// Spending a hit die rolls it; a fixed roll keeps the HP numbers exact.
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await resetSheetHarness();
});

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** A level-3 pact caster with two levels of monk: pact slots and ki, both short rest. */
const pactMonk = () =>
  testCharacter('Hex', [classEntry('Pactcaster', 3), classEntry('Monk', 2)], { cha: 16 });

describe('short rest (TEST-003)', () => {
  const volley = (charId: string, key: string) =>
    startVolley({ key, charId, kind: 'spell', label: 'Scorching Ray', unit: 'ray', total: 3 });

  it("ends the character's rays still to roll, and leaves another's", async () => {
    const doc = pactMonk();
    await renderSheet(doc);
    volley(doc.id, 'mine');
    volley('someone else', 'theirs');
    await takeShortRest();
    expect(Object.keys(attackVolleyStore.getState().volleys)).toEqual(['theirs']);
    attackVolleyStore.setState({ volleys: {} });
  });

  it('refills pact slots and ki on screen, and says what it restored', async () => {
    const sheet = await renderSheet(pactMonk());
    expect(pips('Pact slot')).toEqual(['available', 'available']);
    expect(pips('Ki use')).toEqual(['available', 'available']);

    press('Pact slot 1');
    press('Ki use 2');
    expect(pips('Pact slot')).toEqual(['available', 'spent']);
    expect(pips('Ki use')).toEqual(['spent', 'spent']);
    // Saved before resting, as a player's pause would: edits inside one save
    // window fold into one snapshot, and spent-then-restored nets to nothing.
    expect((await sheet.saved()).play.pactSlotsSpent).toBe(1);

    await takeShortRest();

    expect(pips('Pact slot')).toEqual(['available', 'available']);
    expect(pips('Ki use')).toEqual(['available', 'available']);
    expect(notice()).toBe('Short rest: Restored Ki, pact slots');
    const saved = await sheet.saved();
    expect(saved.play.pactSlotsSpent).toBe(0);
    expect(saved.play.resources).toEqual([]);
    expect((await sheet.history())[0]).toBe('Short rest');
  });

  it('leaves slots, long-rest pools, HP and hit dice alone', async () => {
    const sheet = await renderSheet(sorcerer());
    // At full HP a hit die heals nothing, so spend it before taking damage
    // (first tap opens the roll prompt; second tap confirms).
    press('Spend a hit die, 5 of 5 d6 left');
    press('Spend a hit die, 5 of 5 d6 left');
    press('Damage 5 hit points');
    press('Level 1 slot 1');
    press('Sorcery Points use 2');
    const before = { hp: hp().current, dice: hitDiceLeft('d6') };
    expect(before).toEqual({ hp: 22, dice: 4 });

    await takeShortRest();

    expect(left('Level 1 slot')).toBe(3);
    expect(left('Sorcery Points use')).toBe(3);
    expect({ hp: hp().current, dice: hitDiceLeft('d6') }).toEqual(before);
    // Nothing short-rest was spent, and the notice does not pretend otherwise.
    expect(notice()).toBe('Short rest: Nothing to restore');
    const saved = await sheet.saved();
    expect(saved.play.slotsSpent[0]).toBe(1);
    expect(saved.play.resources).toEqual([{ key: 'sorcery-points', used: 2 }]);
  });

  it('gives back one of a pool that regains one, and says how many', async () => {
    const doc = testCharacter('Slow', [classEntry('Monk', 2)]);
    doc.customEffects = [
      {
        kind: 'resource',
        key: 'dice',
        label: 'Test Dice (d8)',
        max: 3,
        resetOn: 'long',
        regainOnShort: 1,
        origin: { label: 'Test', uid: 'test', type: 'custom' },
      },
    ];
    const sheet = await renderSheet(doc);
    expect(screen.getByText('One back on a short rest, all on a long rest')).toBeTruthy();
    press('Test Dice (d8) use 3');
    expect(left('Test Dice (d8) use')).toBe(0);
    await sheet.saved();

    await takeShortRest();

    expect(left('Test Dice (d8) use')).toBe(1);
    expect(notice()).toBe('Short rest: Restored 1 Test Dice (d8)');
    expect((await sheet.saved()).play.resources).toContainEqual({ key: 'dice', used: 2 });
  });

  it('resets This turn action economy to Ready on a short rest', async () => {
    const sheet = await renderSheet(sorcerer());
    for (const label of ['Action', 'Bonus action', 'Reaction']) {
      press(label);
      expect(screen.getByRole('button', { name: label }).getAttribute('aria-pressed')).toBe('true');
    }

    await takeShortRest();

    for (const label of ['Action', 'Bonus action', 'Reaction']) {
      expect(screen.getByRole('button', { name: label }).getAttribute('aria-pressed')).toBe(
        'false',
      );
    }
    expect((await sheet.saved()).play.turn).toEqual({
      action: false,
      bonus: false,
      reaction: false,
    });
  });
});

describe('the short rest sheet', () => {
  /** The open sheet, found by its heading. */
  const restSheet = () => screen.getByRole('dialog', { name: 'Short rest' });
  const inSheet = (name: string) =>
    fireEvent.click(within(restSheet()).getByRole('button', { name }));

  it('spends the hit dice picked only as the rest is taken, rolling each', async () => {
    const sheet = await renderSheet(sorcerer());
    for (let i = 0; i < 3; i++) press('Damage 5 hit points');
    expect(hp().current).toBe(12);

    press('Short rest');
    await screen.findByRole('dialog', { name: 'Short rest' });
    const box = within(restSheet());
    expect(box.getByText('HP 12 of 27')).toBeTruthy();
    expect(box.getByText('Nothing spent comes back on a short rest.')).toBeTruthy();
    // No effects in play, so no list of what the rest ends.
    expect(box.queryByRole('group', { name: 'Ends, by what each one lasts' })).toBeNull();

    inSheet('One more d6 to spend, 5 left');
    inSheet('One more d6 to spend, 4 left');
    // Picked, not spent: nothing is rolled, healed or marked yet.
    expect(box.getByText('HP 12 of 27')).toBeTruthy();
    expect(rollLogStore.getState().rolls).toEqual([]);
    expect(box.getByText(/^Rolls 2d6 as the rest ends/)).toBeTruthy();

    await (await dialog('Short rest')).press('Take the short rest');
    // Each die rolled and logged as the HP card's chip rolls them.
    const rolls = rollLogStore.getState().rolls;
    expect(rolls.map((r) => [r.label, r.kind])).toEqual([
      ['Hit die (d6)', 'heal'],
      ['Hit die (d6)', 'heal'],
    ]);
    // Two of 1d6 + 1 from 12 stay under the 27 maximum.
    const healed = rolls.reduce((sum, r) => sum + r.total, 0);
    expect(hitDiceLeft('d6')).toBe(3);
    expect(hp().current).toBe(12 + healed);
    expect(notice()).toBe(`Short rest: Hit Dice healed ${String(healed)}`);
    const saved = await sheet.saved();
    expect(saved.play.hitDiceSpent).toEqual({ d6: 2 });
    expect(saved.play.currentHp).toBe(12 + healed);
    expect((await sheet.history())[0]).toBe('Short rest');
  });

  it('heals once more as the rest ends with an ally’s song, with a die spent', async () => {
    const sheet = await renderSheet(sorcerer());
    for (let i = 0; i < 3; i++) press('Damage 5 hit points');
    press('Short rest');
    await screen.findByRole('dialog', { name: 'Short rest' });
    const box = within(restSheet());
    inSheet('One more d6 to spend, 5 left');
    // A 2014 character may tick a bard's song, its die picked: with none of
    // their own, it waits behind one closed line.
    fireEvent.click(box.getByText('Healing from an ally'));
    fireEvent.click(box.getByRole('checkbox', { name: /^A bard's Song of Rest/ }));
    fireEvent.change(box.getByRole('combobox', { name: "A bard's Song of Rest: die" }), {
      target: { value: '1d8' },
    });

    await (await dialog('Short rest')).press('Take the short rest');
    const rolls = rollLogStore.getState().rolls;
    // The die first, then the song: the log shows the newest first.
    expect(rolls.map((r) => [r.label, r.expr, r.kind])).toEqual([
      ["A bard's Song of Rest", '1d8', 'heal'],
      ['Hit die (d6)', '1d6+1', 'heal'],
    ]);
    const [song, die] = rolls.map((r) => r.total);
    expect(hp().current).toBe(12 + (die ?? 0) + (song ?? 0));
    expect(notice()).toBe(
      `Short rest: Hit Die healed ${String(die)} · A bard's Song of Rest healed ${String(song)}`,
    );
    expect((await sheet.saved()).play.currentHp).toBe(12 + (die ?? 0) + (song ?? 0));
  });

  it('heals by an ally’s song ticked with no Hit Die spent, saying the rule', async () => {
    await renderSheet(sorcerer());
    for (let i = 0; i < 3; i++) press('Damage 5 hit points');
    press('Short rest');
    await screen.findByRole('dialog', { name: 'Short rest' });
    const box = within(restSheet());
    fireEvent.click(box.getByText('Healing from an ally'));
    fireEvent.click(box.getByRole('checkbox', { name: /^A bard's Song of Rest/ }));
    expect(box.getByText(/^No Hit Die is picked here: by the rules these heal only/)).toBeTruthy();

    await (await dialog('Short rest')).press('Take the short rest');
    const rolls = rollLogStore.getState().rolls;
    expect(rolls.map((r) => [r.label, r.expr])).toEqual([["A bard's Song of Rest", '1d6']]);
    const song = rolls[0]?.total ?? 0;
    expect(hp().current).toBe(12 + song);
    expect(hitDiceLeft('d6')).toBe(5);
    expect(notice()).toBe(`Short rest: A bard's Song of Rest healed ${String(song)}`);
  });

  it('heals no higher than the maximum 2014 Exhaustion halves', async () => {
    const doc = sorcerer();
    doc.play.conditions = [{ id: 'Exhaustion', level: 4 }];
    doc.play.currentHp = 5;
    doc.play.hpInitialized = true;
    await renderSheet(doc);
    const halved = hp().max;
    expect(halved).toBeLessThan(27);
    press('Short rest');
    await screen.findByRole('dialog', { name: 'Short rest' });
    // Five dice of 1d6 + 1 heal 10 at the least, past the halved maximum.
    for (let left = 5; left > 0; left--) inSheet(`One more d6 to spend, ${String(left)} left`);
    await (await dialog('Short rest')).press('Take the short rest');
    expect(hp().current).toBe(halved);
    expect(notice()).toMatch(
      new RegExp(`^Short rest: Hit Dice healed ${String(halved - 5)} of \\d+$`),
    );
  });

  it('says what a heal gave when the maximum holds it below the roll', async () => {
    // Every die lands on its 12th face or its highest: a d6 on 6, a d12 on 12.
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(<T,>(a: T) => {
      (a as unknown as Uint32Array)[0] = 11;
      return a;
    });
    await renderSheet(sorcerer());
    press('Damage 5 hit points');
    press('Short rest');
    await screen.findByRole('dialog', { name: 'Short rest' });
    const box = within(restSheet());
    inSheet('One more d6 to spend, 5 left');
    fireEvent.click(box.getByText('Healing from an ally'));
    fireEvent.click(box.getByRole('checkbox', { name: /^A bard's Song of Rest/ }));
    fireEvent.change(box.getByRole('combobox', { name: "A bard's Song of Rest: die" }), {
      target: { value: '1d12' },
    });
    await (await dialog('Short rest')).press('Take the short rest');
    // The die's 7 brings 22 back to the 27 maximum, so the song's 12 heals nothing.
    expect(hp().current).toBe(27);
    expect(notice()).toBe(
      "Short rest: Hit Die healed 5 of 7 · A bard's Song of Rest healed 0 of 12",
    );
  });

  it('says when no hit dice are left, and what the rest gives back', async () => {
    const doc = pactMonk();
    doc.play.hitDiceSpent = { d8: 5 };
    doc.play.pactSlotsSpent = 1;
    doc.play.resources = [{ key: 'ki', used: 1 }];
    await renderSheet(doc);

    press('Short rest');
    const box = within(await screen.findByRole('dialog', { name: 'Short rest' }));
    expect(box.getByText('No Hit Dice left to spend. A long rest gives some back.')).toBeTruthy();
    expect(box.queryByRole('button', { name: /^Spend a/ })).toBeNull();
    expect(box.getByText('Gives back Ki and pact slots.')).toBeTruthy();

    await (await dialog('Short rest')).press('Take the short rest');
    // The rest's own words match what the sheet said it would give back.
    expect(notice()).toBe('Short rest: Restored Ki, pact slots');
  });

  it('gives back the slots picked through a recovery pool, spending its use', async () => {
    const doc = sorcerer();
    doc.play.slotsSpent[0] = 3;
    doc.customEffects = [
      {
        kind: 'resource',
        key: 'arcane-recovery',
        label: 'Arcane Recovery',
        max: 1,
        resetOn: 'long',
        recoversSlots: 2,
        recoversBelow: 6,
        origin: { label: 'Test', uid: 'test', type: 'custom' },
      },
    ];
    const sheet = await renderSheet(doc);
    expect(left('Level 1 slot')).toBe(1);

    press('Short rest');
    const pool = within(
      within(await screen.findByRole('dialog', { name: 'Short rest' })).getByRole('region', {
        name: 'Arcane Recovery',
      }),
    );
    expect(pool.getByText('1st-level slots, 3 spent')).toBeTruthy();
    fireEvent.click(
      pool.getByRole('button', { name: 'One more 1st-level slot back, Arcane Recovery' }),
    );
    fireEvent.click(
      pool.getByRole('button', { name: 'One more 1st-level slot back, Arcane Recovery' }),
    );
    expect(pool.getByText('0 of 2 levels left')).toBeTruthy();

    await (await dialog('Short rest')).press('Take the short rest');
    expect(left('Level 1 slot')).toBe(3);
    expect(notice()).toBe('Short rest: Arcane Recovery: 2 1st-level slots');
    const saved = await sheet.saved();
    expect(saved.play.slotsSpent[0]).toBe(1);
    expect(saved.play.resources).toEqual([{ key: 'arcane-recovery', used: 1 }]);

    // Its use is spent until a long rest: the next short rest does not offer it.
    press('Short rest');
    const again = within(await screen.findByRole('dialog', { name: 'Short rest' }));
    expect(again.queryByRole('region', { name: 'Arcane Recovery' })).toBeNull();
  });
});

describe('long rest (TEST-003)', () => {
  it('asks first in its sheet, even with no effects in play, and closing it changes nothing', async () => {
    const sheet = await renderSheet(sorcerer());
    press('Damage 5 hit points');
    press('Level 1 slot 1');

    const button = screen.getByRole('button', { name: 'Long rest' });
    button.focus();
    fireEvent.click(button);
    const ask = await dialog('Long rest');
    expect(ask.text).toContain('regain half your hit dice');
    expect(screen.getByRole('button', { name: 'Take the long rest' })).toBeTruthy();
    await dismiss();
    // Focus is back on the button that asked.
    expect(document.activeElement).toBe(button);

    expect(hp().current).toBe(22);
    expect(left('Level 1 slot')).toBe(3);
    expect(notice()).toBeUndefined();
    expect(await sheet.history()).not.toContain('Long rest');
    // The toast is findable: the next rest's notice does appear, so the
    // undefined above means no notice rather than a toast the helper missed.
    await takeShortRest();
    expect(notice()).toBe('Short rest: Nothing to restore');
  });

  it('restores HP, slots and pools, takes an exhaustion level and regains half the hit dice', async () => {
    const sheet = await renderSheet(sorcerer());
    for (let i = 0; i < 3; i++) {
      press(`Spend a hit die, ${5 - i} of 5 d6 left`);
      press(`Spend a hit die, ${5 - i} of 5 d6 left`);
    }
    press('Damage 5 hit points');
    press('Damage 5 hit points');
    press('Level 1 slot 1');
    press('Level 3 slot 2');
    press('Sorcery Points use 2');
    await sheet.conditions();
    press('Increase exhaustion');
    press('Increase exhaustion');
    await dismiss();
    expect(hp()).toEqual({ current: 17, max: 27, temp: 0 });
    expect(hitDiceLeft('d6')).toBe(2);
    expect(pips('Level 3 slot')).toEqual(['spent', 'spent']);
    await sheet.saved();

    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');

    expect(hp()).toEqual({ current: 27, max: 27, temp: 0 });
    expect(pips('Level 1 slot')).toEqual(['available', 'available', 'available', 'available']);
    expect(pips('Level 3 slot')).toEqual(['available', 'available']);
    expect(left('Sorcery Points use')).toBe(5);
    // One level of the two is left, on the condition strip's chip.
    expect(screen.getByRole('button', { name: 'Exhausted 1' })).toBeTruthy();
    // Half of five dice, rounded down: two of the three spent come back.
    expect(hitDiceLeft('d6')).toBe(4);
    expect(notice()).toBe(
      'Long rest complete: Restored +10 HP, spell slots, resources, 1 exhaustion level, 2 hit dice',
    );
    expect((await sheet.history())[0]).toBe('Long rest');
    const saved = await sheet.saved();
    expect(saved.play.hitDiceSpent).toEqual({ d6: 1 });
    expect(saved.play.slotsSpent.every((n) => n === 0)).toBe(true);
  });

  it('resets This turn action economy to Ready on a long rest', async () => {
    const sheet = await renderSheet(sorcerer());
    for (const label of ['Action', 'Bonus action', 'Reaction']) {
      press(label);
      expect(screen.getByRole('button', { name: label }).getAttribute('aria-pressed')).toBe('true');
    }

    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');

    for (const label of ['Action', 'Bonus action', 'Reaction']) {
      expect(screen.getByRole('button', { name: label }).getAttribute('aria-pressed')).toBe(
        'false',
      );
    }
    expect((await sheet.saved()).play.turn).toEqual({
      action: false,
      bonus: false,
      reaction: false,
    });
  });
});

describe("a long rest and an item's charges", () => {
  const staff: DataEntity = {
    name: 'Staff of Healing',
    source: 'XDMG',
    type: 'ST|XDMG',
    rarity: 'rare',
    reqAttune: 'by a Bard, Cleric, or Druid',
    entries: ['This staff has 10 charges.'],
  };

  it('rolls the dawn regain of a staff put away, whose pool the sheet leaves out', async () => {
    const doc = sorcerer();
    doc.equipment = [
      {
        id: 's1',
        ref: { name: 'Staff of Healing', source: 'XDMG' },
        qty: 1,
        equipped: false,
        attuned: true,
      },
    ];
    doc.play.resources = [{ key: 'item-charges:s1', used: 9 }];
    const sheet = await renderSheet(doc, { extra: { item: [staff] } });
    expect(screen.queryByRole('button', { name: /^Staff of Healing charges use/ })).toBeNull();
    // Its 9 spent are kept while it is put away, not over a limit to clear.
    expect(screen.queryByRole('button', { name: 'Bring within limits' })).toBeNull();

    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');

    // The dawn roll (1d6 + 4, so 5 to 10) gives back that many of the 9 spent, 9 at
    // most: rolled, where a refill would say "resources" and give back all 9.
    const back = Number(/(\d+) Staff of Healing charges/.exec(notice() ?? '')?.[1]);
    expect(back).toBeGreaterThanOrEqual(5);
    expect(back).toBeLessThanOrEqual(9);
    const stillSpent = 9 - back;
    expect((await sheet.saved()).play.resources).toEqual(
      stillSpent === 0 ? [] : [{ key: 'item-charges:s1', used: stillSpent }],
    );
  });
});

describe('table rules and moments at a rest (Homebrew Workshop phase 4)', () => {
  afterEach(() => setAppTableRule('hpOnLongRest', undefined));

  it('gives back half the maximum under the app’s rule, chosen before or while the sheet is open', async () => {
    setAppTableRule('hpOnLongRest', 'half');
    await renderSheet(sorcerer());
    for (let i = 0; i < 4; i++) press('Damage 5 hit points');
    expect(hp().current).toBe(7);

    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');

    // Half of 27, rounded down, on top of the 7 left.
    expect(hp().current).toBe(20);
    expect(notice()).toBe('Long rest complete: Restored +13 HP');

    setAppTableRule('hpOnLongRest', 'hitDice');
    press('Damage 5 hit points');
    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');
    // Spent hit dice heal instead, so the rest leaves HP where it was, and says so.
    expect(hp().current).toBe(15);
    expect(notice()).toBe('Long rest complete: Nothing to restore');
  });

  it('fires the long rest’s moments once it is done, and says them in its notice', async () => {
    const dawnwatch: DataEntity = {
      name: 'Dawnwatch',
      source: 'TST',
      entries: ['You wake ready.'],
      castGuidance: { v: 1, moments: [{ at: 'longRest', do: [{ kind: 'tempHp', amount: 5 }] }] },
    };
    const doc = sorcerer();
    doc.feats = [{ ref: { name: 'Dawnwatch', source: 'TST' }, instanceId: 'f1' }];
    const sheet = await renderSheet(doc, { extra: { feat: [dawnwatch] } });
    press('Damage 5 hit points');

    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');

    // The rest takes temporary HP away, so the moment's 5 come after it.
    expect(hp()).toEqual({ current: 27, max: 27, temp: 5 });
    expect(notice()).toBe(
      'Long rest complete: Restored +5 HP · 5 temporary hit points · Dawnwatch',
    );
    expect((await sheet.saved()).play.tempHp).toBe(5);
  });
});

/**
 * A homebrew rod that says its own charges (O1): 7, 1d6 + 1 back at dawn,
 * Cure Wounds for `cost` a casting, one more a level up to 3rd.
 */
const rodOf = (cost = 1, regain: string = '1d6+1'): DataEntity => ({
  name: 'Rod of Mending',
  source: 'HB',
  type: 'RD',
  rarity: 'rare',
  reqAttune: true,
  entries: ['This rod has 7 charges.'],
  castGuidance: {
    v: 1,
    effects: [
      {
        kind: 'charges',
        charges: 7,
        regain,
        ability: 'wis',
        spells: [{ spell: 'Cure Wounds|TST', cost, upTo: 3 }],
      },
    ],
  },
});
const rodEntry = (id: string, equipped = true) => ({
  id,
  ref: { name: 'Rod of Mending', source: 'HB' },
  qty: 1,
  equipped,
  attuned: true,
});

describe("a homebrew item's charges put away", () => {
  const putAway = (used: number) => {
    const doc = sorcerer();
    doc.equipment = [rodEntry('r1', false)];
    doc.play.resources = [{ key: 'item-charges:r1', used }];
    return doc;
  };

  it('never calls them over a limit, not even as the Play tab opens', async () => {
    let flashed = false;
    // Each node as it was added, so a banner taken away again is still seen.
    const watch = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n.textContent?.includes('Bring within limits')) flashed = true;
        }
      }
    });
    const sheet = await renderSheet(putAway(6), { extra: { item: [rodOf()] }, path: 'spells' });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    try {
      await sheet.tab('Play');
      await screen.findByRole('button', { name: 'Long rest' });
    } finally {
      watch.disconnect();
    }
    expect(flashed).toBe(false);
  });

  it('keeps them spent, within limits, and rolls their dawn regain on a long rest', async () => {
    const sheet = await renderSheet(putAway(6), { extra: { item: [rodOf()] } });
    expect(screen.queryByRole('button', { name: /^Rod of Mending charges use/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bring within limits' })).toBeNull();

    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');

    // 1d6 + 1 back, 2 to 7, of the 6 spent: rolled, not refilled.
    const back = Number(/(\d+) Rod of Mending charges/.exec(notice() ?? '')?.[1]);
    expect(back).toBeGreaterThanOrEqual(2);
    expect(back).toBeLessThanOrEqual(6);
    const stillSpent = 6 - back;
    expect((await sheet.saved()).play.resources).toEqual(
      stillSpent === 0 ? [] : [{ key: 'item-charges:r1', used: stillSpent }],
    );
  });

  it('keeps them spent when the rest of the sheet is brought within limits', async () => {
    // More level 1 slots spent than a level 5 sorcerer has.
    const doc = putAway(6);
    doc.play.slotsSpent[0] = 9;
    const sheet = await renderSheet(doc, { extra: { item: [rodOf()] } });
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toMatch(/Level 1 spell slots spent: 9/);
    expect(alert).not.toMatch(/Rod of Mending/);

    press('Bring within limits');
    const saved = await sheet.saved();
    expect(saved.play.slotsSpent[0]).toBe(4);
    expect(saved.play.resources).toEqual([{ key: 'item-charges:r1', used: 6 }]);
  });

  it('keeps them spent through a long rest when they never come back', async () => {
    const sheet = await renderSheet(putAway(3), { extra: { item: [rodOf(1, 'none')] } });
    press('Long rest');
    await (await dialog('Long rest')).press('Take the long rest');
    expect(notice()).not.toContain('Rod of Mending');
    expect((await sheet.saved()).play.resources).toEqual([{ key: 'item-charges:r1', used: 3 }]);
  });
});
