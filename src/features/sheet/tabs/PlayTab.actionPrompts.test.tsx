// @vitest-environment jsdom
// Every Play-tab action and non-d20 roll opens the roll prompt first instead
// of auto-rolling on click: Healing Hands opens a heal prompt with Add bonus
// and Cancel safety, Sneak Attack opens a damage prompt with a selector over
// qualifying weapons (plus standalone), save actions show their DC and cost,
// HP-card hit dice prompt before spending, and Portent prompts before rolling.
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiceRollDetail, RollResult } from '@/dice/types';
import type { CharacterDoc, DataEntity } from '@/engine/types';
import { rollLogStore } from '@/stores/rollLog';
import { RollToast } from '@/ui/RollToast';
import {
  classEntry,
  hitDiceLeft,
  hp,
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

beforeEach(() => {
  localStorage.clear();
  rollLogStore.getState().clear();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await resetSheetHarness();
});

function nextFaces(...faces: number[]) {
  const queue = [...faces];
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
    const face = queue.shift();
    if (face === undefined) throw new Error('rolled more dice than the test set up');
    if (buf instanceof Uint32Array) buf[0] = face - 1;
    return buf;
  });
}

const rolls = () => rollLogStore.getState().rolls;
const dice = (r: RollResult | undefined) =>
  (r?.terms ?? [])
    .filter((t): t is DiceRollDetail => t.kind === 'dice')
    .map((t) => `d${String(t.sides)} [${t.rolls.map((x) => x.v).join(', ')}]`);
const press = (el: HTMLElement, name: string | RegExp) =>
  fireEvent.click(within(el).getByRole('button', { name }));

const RAPIER: DataEntity = {
  name: 'Rapier',
  source: 'TST',
  type: 'M',
  weaponCategory: 'martial',
  weapon: true,
  dmg1: '1d8',
  dmgType: 'P',
  property: ['F'],
};

const SNEAK_FEAT: DataEntity = {
  name: 'Sneak Attack',
  source: 'TST',
  entries: [
    'Once per turn, you can deal an extra {@damage 2d6} damage to one creature you hit with an attack. The attack must use a finesse or a ranged weapon.',
  ],
};

describe('action and non-d20 roll prompts', () => {
  it('opens a heal prompt for Healing Hands with Add bonus and Cancel safety', async () => {
    const origin = { label: 'Aasimar', uid: 'race|aasimar|tst', type: 'race' } as const;
    const doc = testCharacter('Sera', [classEntry('Warrior', 3)], { str: 14, con: 14 });
    doc.customEffects = [
      {
        origin,
        kind: 'resource',
        key: 'healing-hands',
        label: 'Healing Hands',
        max: 1,
        resetOn: 'long',
      },
      {
        origin,
        kind: 'action',
        economy: 'action',
        label: 'Healing Hands',
        roll: '2d4',
        heals: true,
      },
    ];
    const sheet = await renderSheet(doc);
    render(<RollToast />);

    // First click opens the prompt without rolling or spending anything.
    nextFaces();
    fireEvent.click(screen.getByTitle('Healing Hands'));
    expect(rolls()).toHaveLength(0);
    const group = screen.getByRole('group', { name: 'Healing Hands, choose and heal' });
    expect(group.textContent).toContain('2d4');
    expect(group.textContent).toContain('Marks your action and spends a Healing Hands use.');

    // Cancelling leaves uses and turn economy untouched.
    press(group, 'Cancel this roll');
    expect(rolls()).toHaveLength(0);
    expect((await sheet.saved()).play.resources).toEqual([]);
    expect((await sheet.saved()).play.turn?.action ?? false).toBe(false);

    // Re-open, add a custom bonus, then confirm with Heal.
    fireEvent.click(screen.getByTitle('Healing Hands'));
    const reopen = screen.getByRole('group', { name: 'Healing Hands, choose and heal' });
    press(reopen, 'Add bonus');
    const form = within(reopen).getByRole('group', { name: 'Add bonus' });
    fireEvent.change(within(form).getByLabelText('Name'), {
      target: { value: 'Disciple of Life' },
    });
    fireEvent.change(within(form).getByLabelText('Dice or bonus'), { target: { value: '4' } });
    press(form, 'Add');
    expect(reopen.textContent).toContain('+ 4 Disciple of Life');

    nextFaces(3, 2);
    press(reopen, 'Heal');
    const landed = rolls()[0];
    expect(landed?.kind).toBe('heal');
    expect(landed?.label).toBe('Healing Hands');
    expect(landed?.total).toBe(9);
    const saved = await sheet.saved();
    expect(saved.play.resources).toEqual([{ key: 'healing-hands', used: 1 }]);
    expect(saved.play.turn?.action).toBe(true);
  });

  it('opens Sneak Attack on a selectable qualifying weapon with Sneak Attack pre-checked', async () => {
    const doc = testCharacter('Vex', [classEntry('Warrior', 3)], { str: 14, dex: 16, con: 12 });
    doc.feats = [{ ref: { name: 'Sneak Attack', source: 'TST' }, instanceId: 'f1' }];
    doc.customEffects = [
      {
        origin: { label: 'Sneak Attack', uid: 'feat|sneak attack|tst', type: 'feat' },
        kind: 'action',
        economy: 'none',
        label: 'Sneak Attack',
        roll: '2d6',
      },
    ];
    doc.equipment = [
      {
        id: 'e1',
        ref: { name: 'Longsword', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
      {
        id: 'e2',
        ref: { name: 'Rapier', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
      {
        id: 'e3',
        ref: { name: 'Shortbow', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    const sheet = await renderSheet(doc, {
      extra: { baseitem: [RAPIER], feat: [SNEAK_FEAT] },
    });
    render(<RollToast />);

    // Tapping Sneak Attack opens the weapon picker with only finesse/ranged weapons + standalone.
    nextFaces();
    fireEvent.click(screen.getByTitle('Sneak Attack'));
    expect(rolls()).toHaveLength(0);
    const group = screen.getByRole('group', { name: 'Rapier piercing damage, choose and roll' });
    const picker = within(group).getByRole('group', { name: 'Weapon for Sneak Attack' });
    expect(
      within(picker)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Rapier', 'Shortbow', 'Sneak Attack only']);
    // Sneak Attack starts checked ON.
    expect(
      within(group)
        .getByRole('button', { name: /^\+2d6 Sneak Attack, once a turn/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');

    // Cancel leaves once-per-turn untouched.
    press(group, 'Cancel this roll');
    expect(rolls()).toHaveLength(0);
    expect((await sheet.saved()).play.turn?.once ?? []).toEqual([]);

    // If Shortbow just crit, tapping Sneak Attack starts on Shortbow with crit doubling both.
    const shortbowAttack = screen.getByTitle('Shortbow attack');
    nextFaces(20);
    fireEvent.click(shortbowAttack);
    fireEvent.click(shortbowAttack);

    fireEvent.click(screen.getByTitle('Sneak Attack'));
    const bowPrompt = screen.getByRole('group', {
      name: 'Shortbow piercing damage, choose and roll',
    });
    expect(bowPrompt.textContent).toContain('Critical hit');
    nextFaces(4, 2, 5, 6, 3, 1);
    press(bowPrompt, 'Roll');
    const [sneak, bow] = rolls();
    expect(bow?.label).toBe('Shortbow piercing damage');
    expect(dice(bow)).toEqual(['d6 [4, 2]']);
    expect(sneak?.label).toBe('Sneak Attack');
    expect(dice(sneak)).toEqual(['d6 [5, 6, 3, 1]']);
    expect((await sheet.saved()).play.turn?.once).toHaveLength(1);
  });

  it('opens a damage prompt with DC and spending note for save-based actions', async () => {
    const origin = { label: 'Dragonborn', uid: 'race|dragonborn|tst', type: 'race' } as const;
    const doc = testCharacter('Brax', [classEntry('Warrior', 3)], { str: 16, con: 14 });
    doc.customEffects = [
      {
        origin,
        kind: 'resource',
        key: 'breath-weapon',
        label: 'Breath Weapon',
        max: 2,
        resetOn: 'long',
      },
      {
        origin,
        kind: 'action',
        economy: 'action',
        label: 'Breath Weapon',
        roll: '2d6',
        save: { targetAbility: 'dex', dcAbility: 'con' },
      },
    ];
    const sheet = await renderSheet(doc);
    render(<RollToast />);

    nextFaces();
    fireEvent.click(screen.getByTitle('Breath Weapon'));
    const group = screen.getByRole('group', { name: 'Breath Weapon, choose and roll' });
    expect(group.textContent).toContain('DC 12 DEX save');
    expect(group.textContent).toContain('Marks your action and spends a Breath Weapon use.');
    press(group, 'Cancel this roll');
    expect((await sheet.saved()).play.resources).toEqual([]);

    fireEvent.click(screen.getByTitle('Breath Weapon'));
    nextFaces(4, 5);
    press(screen.getByRole('group', { name: 'Breath Weapon, choose and roll' }), 'Roll');
    expect(rolls()[0]?.total).toBe(9);
    expect((await sheet.saved()).play.resources).toEqual([{ key: 'breath-weapon', used: 1 }]);
  });

  it('prompts before spending an HP-card Hit Die, and Cancel spends nothing', async () => {
    const doc: CharacterDoc = testCharacter('Grog', [classEntry('Warrior', 3)], {
      str: 16,
      con: 14,
    });
    doc.play.hpInitialized = true;
    doc.play.currentHp = 10;
    await renderSheet(doc);
    render(<RollToast />);

    nextFaces();
    fireEvent.click(screen.getByRole('button', { name: 'Spend a hit die, 3 of 3 d10 left' }));
    expect(rolls()).toHaveLength(0);
    expect(hitDiceLeft('d10')).toBe(3);
    expect(hp().current).toBe(10);
    const group = screen.getByRole('group', { name: 'Use d10 Hit Die, choose and heal' });
    press(group, 'Cancel this use');
    expect(hitDiceLeft('d10')).toBe(3);
    expect(hp().current).toBe(10);

    fireEvent.click(screen.getByRole('button', { name: 'Spend a hit die, 3 of 3 d10 left' }));
    nextFaces(6);
    press(screen.getByRole('group', { name: 'Use d10 Hit Die, choose and heal' }), 'Heal');
    expect(rolls()[0]?.kind).toBe('heal');
    expect(rolls()[0]?.total).toBe(8);
    expect(hitDiceLeft('d10')).toBe(2);
    expect(hp().current).toBe(18);
  });

  it('prompts before rolling Portent numbers, and Cancel rolls nothing', async () => {
    const doc = testCharacter('Seer', [classEntry('Warrior', 1)]);
    doc.customEffects = [
      {
        kind: 'resource',
        key: 'portent',
        label: 'Portent',
        max: 2,
        resetOn: 'long',
        foretell: true,
        origin: { label: 'Portent', uid: 'portent', type: 'custom' },
      },
    ];
    const sheet = await renderSheet(doc);
    render(<RollToast />);

    nextFaces();
    fireEvent.click(screen.getByRole('button', { name: 'Roll Portent: 2 d20s to foretell' }));
    expect(rolls()).toHaveLength(0);
    const group = screen.getByRole('group', { name: 'Roll Portent, choose and roll' });
    press(group, 'Cancel this roll');
    expect((await sheet.saved()).play.foretold).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Roll Portent: 2 d20s to foretell' }));
    nextFaces(18, 3);
    press(screen.getByRole('group', { name: 'Roll Portent, choose and roll' }), 'Roll');
    expect(rolls()[0]?.label).toBe('Portent');
    expect((await sheet.saved()).play.foretold).toEqual({ portent: [18, 3] });
  });

  it('keeps standalone spell-attack bonus actions out of the weapon rider picker', async () => {
    const archer: DataEntity = {
      name: 'Starry Form: Archer',
      source: 'TST',
      entries: [
        'As a bonus action, you can make a ranged spell attack against one creature within 60 feet. On a hit, the attack deals {@damage 1d8} radiant damage.',
      ],
    };
    const doc = testCharacter('Astra', [classEntry('Warrior', 3)], { str: 14, wis: 16 });
    doc.feats = [{ ref: { name: 'Starry Form: Archer', source: 'TST' }, instanceId: 'f1' }];
    doc.customEffects = [
      {
        origin: { label: 'Starry Form: Archer', uid: 'feat|starry form: archer|tst', type: 'feat' },
        kind: 'action',
        economy: 'bonus',
        label: 'Starry Form: Archer',
        roll: '1d8',
      },
    ];
    doc.equipment = [
      {
        id: 'e1',
        ref: { name: 'Longsword', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    await renderSheet(doc, { extra: { feat: [archer] } });
    render(<RollToast />);

    nextFaces();
    fireEvent.click(screen.getByTitle('Starry Form: Archer'));
    const group = screen.getByRole('group', { name: 'Starry Form: Archer, choose and roll' });
    expect(within(group).queryByRole('group', { name: /^Weapon for / })).toBeNull();
  });

  it('starts Sneak Attack on standalone when the attack in play does not qualify', async () => {
    const doc = testCharacter('Vex', [classEntry('Warrior', 3)], { str: 14, dex: 16, con: 12 });
    doc.feats = [{ ref: { name: 'Sneak Attack', source: 'TST' }, instanceId: 'f1' }];
    doc.customEffects = [
      {
        origin: { label: 'Sneak Attack', uid: 'feat|sneak attack|tst', type: 'feat' },
        kind: 'action',
        economy: 'none',
        label: 'Sneak Attack',
        roll: '2d6',
      },
    ];
    doc.equipment = [
      {
        id: 'e1',
        ref: { name: 'Longsword', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
      {
        id: 'e2',
        ref: { name: 'Rapier', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    await renderSheet(doc, { extra: { baseitem: [RAPIER], feat: [SNEAK_FEAT] } });
    render(<RollToast />);

    // Attack with Longsword (non-finesse), then tap Sneak Attack.
    const longswordAttack = screen.getByTitle('Longsword attack');
    nextFaces(15);
    fireEvent.click(longswordAttack);
    fireEvent.click(longswordAttack);

    fireEvent.click(screen.getByTitle('Sneak Attack'));
    const group = screen.getByRole('group', { name: 'Sneak Attack, choose and roll' });
    const picker = within(group).getByRole('group', { name: 'Weapon for Sneak Attack' });
    expect(
      within(picker)
        .getByRole('button', { name: 'Sneak Attack only' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });
});
