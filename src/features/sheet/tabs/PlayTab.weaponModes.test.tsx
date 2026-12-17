// @vitest-environment jsdom
// A weapon's ways to attack, through the real sheet and the roll toast: one
// hand or two, melee or thrown, picked in the attack prompt and the damage
// prompt alike, carried from the attack to its damage and to the next attack;
// the Off-hand and opportunity attack claims, which take each other back; who
// may attack in the off hand (2014 and 2024, Dual Wielder, a hand crossbow),
// what its damage keeps (Two-Weapon Fighting, Crossbow Expert), and what it
// spends (the bonus action, or with Nick nothing); smites on a throw.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiceRollDetail, RollResult } from '@/dice/types';
import type { CharacterDoc, DataEntity } from '@/engine/types';
import { setQuickRoll } from '@/lib/quickRoll';
import { setRememberWeaponMode } from '@/lib/weaponModePref';
import { rollLogStore } from '@/stores/rollLog';
import { RollToast } from '@/ui/RollToast';
import {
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

beforeEach(() => {
  localStorage.clear();
  rollLogStore.getState().clear();
});
afterEach(async () => {
  setQuickRoll(false);
  vi.restoreAllMocks();
  await resetSheetHarness();
});

/** The faces the next dice show, in order (the roller draws from crypto). */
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
/** A roll's die groups as "d8 [3, 5]" faces. */
const dice = (r: RollResult | undefined) =>
  (r?.terms ?? [])
    .filter((t): t is DiceRollDetail => t.kind === 'dice')
    .map((t) => `d${String(t.sides)} [${t.rolls.map((x) => x.v).join(', ')}]`);
const mods = (r: RollResult | undefined) =>
  (r?.terms ?? []).flatMap((t) => (t.kind === 'mod' ? [t.value] : []));

const attack = (weapon: string) => screen.getByTitle(`${weapon} attack`);
/** The prompt open for `label`: a d20 test's, or a damage roll's. */
const prompt = (label: string) => screen.getByRole('group', { name: `${label}, choose and roll` });
/** Presses a button inside `el` by its name. */
const press = (el: HTMLElement, name: string | RegExp) =>
  fireEvent.click(within(el).getByRole('button', { name }));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const pressed = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true';
const nextAttack = () => screen.queryByRole('button', { name: /^Next attack/ });
/** The prompt's weapon mode control. */
const grip = (group: HTMLElement) => within(group).getByRole('group', { name: 'Weapon mode' });
/** The segments of `group`'s weapon mode control, as they read, the picked one starred. */
const segments = (group: HTMLElement) =>
  within(grip(group))
    .getAllByRole('button')
    .map((b) => `${b.textContent ?? ''}${pressed(b) ? ' *' : ''}`);
/** Picks a weapon mode by its segment's words. */
const pick = (group: HTMLElement, name: string | RegExp) =>
  fireEvent.click(within(grip(group)).getByRole('button', { name }));
const OFF_HAND = /^Off-hand, /;
const OPPORTUNITY = /^Opportunity attack, this roll/;
/** The claim's pill in `group`, or null. */
const claim = (group: HTMLElement, name: RegExp) => within(group).queryByRole('button', { name });

const spear: DataEntity = {
  name: 'Spear',
  source: 'TST',
  type: 'M',
  weaponCategory: 'simple',
  weapon: true,
  dmg1: '1d6',
  dmg2: '1d8',
  dmgType: 'P',
  property: ['T', 'V'],
  range: '20/60',
};
const handaxe: DataEntity = {
  name: 'Handaxe',
  source: 'TST',
  type: 'M',
  weaponCategory: 'simple',
  weapon: true,
  dmg1: '1d6',
  dmgType: 'S',
  property: ['L', 'T'],
  range: '20/60',
};
const handCrossbow: DataEntity = {
  name: 'Hand Crossbow',
  source: 'TST',
  type: 'R',
  weaponCategory: 'martial',
  weapon: true,
  dmg1: '1d6',
  dmgType: 'P',
  property: ['A', 'L', 'LD'],
  range: '30/120',
};
/** A light blade whose Nick mastery anyone may use, so no class need master it. */
const nickKnife: DataEntity = {
  name: 'Nick Knife',
  source: 'TST',
  type: 'M',
  weaponCategory: 'simple',
  weapon: true,
  dmg1: '1d4',
  dmgType: 'P',
  property: ['F', 'L'],
  mastery: [{ uid: 'Nick|XPHB', note: 'Anyone wielding it can use this mastery.' }],
};
const feat = (name: string): DataEntity => ({ name, source: 'TST', entries: [`${name}.`] });
const FEATS = ['Two-Weapon Fighting', 'Dual Wielder (Strength)', 'Dual Wielder', 'Crossbow Expert'];
const world = {
  extra: { baseitem: [spear, handaxe, handCrossbow, nickKnife], feat: FEATS.map(feat) },
};

const ref = (name: string) => ({ name, source: 'TST' });
const carried = (...names: string[]): CharacterDoc['equipment'] =>
  names.map((name, i) => ({
    id: `e${String(i + 1)}`,
    ref: ref(name),
    qty: 1,
    equipped: true,
    attuned: false,
  }));

/**
 * A warrior with STR 16 (+3) and DEX 16 (+3), level 5 (Extra Attack) unless
 * said, carrying `weapons`, with `feats` and what `more` sets.
 */
function warrior(
  weapons: string[],
  {
    feats = [],
    level = 5,
    rules = '2014',
  }: { feats?: string[]; level?: number; rules?: '2014' | '2024' } = {},
  more: (doc: CharacterDoc) => void = () => {},
) {
  const doc = testCharacter('Grog', [classEntry('Warrior', level)], { str: 16, dex: 16, con: 14 });
  doc.play.currentHp = 20;
  doc.play.hpInitialized = true;
  doc.rulesVersion = rules;
  doc.equipment = carried(...weapons);
  doc.feats = feats.map((name, i) => ({ ref: ref(name), instanceId: `f${String(i)}` }));
  more(doc);
  return doc;
}

describe('a weapon with more than one way to attack', () => {
  it('picks a grip or a throw in the attack prompt, the throw a ranged attack', async () => {
    await renderSheet(warrior(['Spear']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Spear'));
    let group = prompt('Spear attack');
    expect(segments(group)).toEqual(['1H · 1d6 *', '2H · 1d8', 'Thrown · 20/60']);
    // Each short segment says its grip to a screen reader, after the words it shows.
    expect(within(grip(group)).getByRole('button', { name: '1H · 1d6 (one-handed)' })).toBeTruthy();
    expect(claim(group, OPPORTUNITY)).not.toBeNull();

    pick(group, 'Thrown · 20/60');
    group = prompt('Spear (thrown) attack');
    expect(segments(group)).toEqual(['1H · 1d6', '2H · 1d8', 'Thrown · 20/60 *']);
    // A throw is no opportunity attack.
    expect(claim(group, OPPORTUNITY)).toBeNull();
    nextFaces(15);
    press(group, 'Roll');
    expect(rolls()[0]?.label).toBe('Spear (thrown) attack');
    expect(rolls()[0]?.meta?.attack).toMatchObject({ of: 'Spear', weaponMode: 'thrown' });

    // Its hit offers the thrown damage, and the damage prompt opens thrown,
    // with no mode control: the attack's prompt asked it already.
    nextFaces();
    fireEvent.click(button('Damage · 1d6+3'));
    const damage = prompt('Spear piercing damage (thrown)');
    expect(within(damage).queryByRole('group', { name: 'Weapon mode' })).toBeNull();
    nextFaces(4);
    press(damage, 'Roll');
    expect(rolls()[0]?.label).toBe('Spear piercing damage (thrown)');
    expect(dice(rolls()[0])).toEqual(['d6 [4]']);
    expect(mods(rolls()[0])).toEqual([3]);
  });

  it('keeps the mode control on the damage prompt when Quick Roll skipped the attack prompt', async () => {
    setQuickRoll(true);
    await renderSheet(warrior(['Spear']), world);
    render(<RollToast />);
    // The attack rolls with the tap: no prompt showed its modes.
    nextFaces(15);
    fireEvent.click(attack('Spear'));
    expect(rolls()[0]?.label).toBe('Spear attack');
    nextFaces();
    fireEvent.click(button('Damage · 1d6+3'));
    const damage = prompt('Spear piercing damage');
    expect(segments(damage)).toEqual(['1H · 1d6 *', '2H · 1d8', 'Thrown · 20/60']);
  });

  it('carries the mode an attack was rolled in to its damage chip and the next attack', async () => {
    await renderSheet(warrior(['Spear']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Spear'));
    pick(prompt('Spear attack'), '2H · 1d8 (two-handed)');
    nextFaces(15);
    press(prompt('Spear (two-handed) attack'), 'Roll');

    // The damage chip, tapped after the two-handed attack, asks two-handed.
    nextFaces();
    fireEvent.click(screen.getByTitle('Spear piercing damage'));
    const damage = prompt('Spear piercing damage (two-handed)');
    expect(segments(damage)).toEqual(['1H · 1d6', '2H · 1d8 *', 'Thrown · 20/60']);
    nextFaces(5);
    press(damage, 'Roll');
    expect(dice(rolls()[0])).toEqual(['d8 [5]']);

    // Its next attack opens two-handed too.
    fireEvent.click(button(/^Next attack/));
    expect(segments(prompt('Spear (two-handed) attack'))).toEqual([
      '1H · 1d6',
      '2H · 1d8 *',
      'Thrown · 20/60',
    ]);
  });

  it('rebuilds the damage prompt as the mode changes', async () => {
    await renderSheet(warrior(['Spear']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(screen.getByTitle('Spear piercing damage'));
    let group = prompt('Spear piercing damage');
    expect(group.textContent).toContain('1d6+3 piercing');
    pick(group, '2H · 1d8 (two-handed)');
    group = prompt('Spear piercing damage (two-handed)');
    expect(group.textContent).toContain('1d8+3 piercing');
    pick(group, 'Thrown · 20/60');
    group = prompt('Spear piercing damage (thrown)');
    expect(group.textContent).toContain('1d6+3 piercing');
    nextFaces(2);
    press(group, 'Roll');
    expect(rolls()[0]?.label).toBe('Spear piercing damage (thrown)');
  });

  it('names a versatile weapon’s two dice in its segments, and a thrown one melee or thrown', async () => {
    await renderSheet(warrior(['Longsword', 'Handaxe']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Longsword'));
    expect(segments(prompt('Longsword attack'))).toEqual([
      'One-handed · 1d8 *',
      'Two-handed · 1d10',
    ]);
    press(prompt('Longsword attack'), 'Cancel this roll');
    fireEvent.click(attack('Handaxe'));
    expect(segments(prompt('Handaxe attack'))).toEqual(['Melee *', 'Thrown · 20/60 ft.']);
    // The subtitle names the two-handed die, which no chip of its own rolls now.
    expect(screen.getByText('versatile (1d10)')).toBeTruthy();
    expect(screen.queryByTitle('Longsword slashing damage (two-handed)')).toBeNull();
  });

  it('starts each weapon on the mode it was last used in while Remember weapon mode is on', async () => {
    setRememberWeaponMode(true);
    await renderSheet(warrior(['Spear', 'Handaxe']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Spear'));
    pick(prompt('Spear attack'), 'Thrown · 20/60');
    press(prompt('Spear (thrown) attack'), 'Cancel this roll');
    fireEvent.click(attack('Spear'));
    expect(prompt('Spear (thrown) attack')).toBeTruthy();
    press(prompt('Spear (thrown) attack'), 'Cancel this roll');
    // Another weapon keeps its own.
    fireEvent.click(attack('Handaxe'));
    expect(prompt('Handaxe attack')).toBeTruthy();
  });

  it('starts one-handed every time while the setting is off', async () => {
    await renderSheet(warrior(['Spear']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Spear'));
    pick(prompt('Spear attack'), 'Thrown · 20/60');
    press(prompt('Spear (thrown) attack'), 'Cancel this roll');
    fireEvent.click(attack('Spear'));
    expect(prompt('Spear attack')).toBeTruthy();
  });
});

describe('the Off-hand and opportunity attack claims', () => {
  it('reads as how the attack is made, and each takes the other back', async () => {
    await renderSheet(warrior(['Dagger', 'Longsword']), world);
    render(<RollToast />);
    nextFaces();
    // A longsword is not light: no Off-hand without Dual Wielder.
    fireEvent.click(attack('Longsword'));
    expect(claim(prompt('Longsword attack'), OFF_HAND)).toBeNull();
    press(prompt('Longsword attack'), 'Cancel this roll');

    fireEvent.click(attack('Dagger'));
    const group = prompt('Dagger attack');
    const off = claim(group, OFF_HAND) as HTMLElement;
    const opportunity = claim(group, OPPORTUNITY) as HTMLElement;
    expect(off.getAttribute('aria-label')).toBe(
      'Off-hand, bonus action: Takes your bonus action, and its damage leaves out a positive ability modifier',
    );
    // Off, each wears its own icon, never a buff's green chevrons.
    for (const pill of [off, opportunity]) {
      expect(pill.querySelector('[class*="chevrons-up"]')).toBeNull();
    }
    expect(off.querySelector('[class*="swords"]')).not.toBeNull();
    expect(opportunity.querySelector('[class*="zap"]')).not.toBeNull();

    // Claimed, the attack is the off hand's, and its label says so.
    fireEvent.click(off);
    let now = prompt('Dagger (off hand) attack');
    expect(pressed(claim(now, OFF_HAND) as HTMLElement)).toBe(true);
    expect(claim(now, OFF_HAND)?.className).toContain('bg-ink');
    fireEvent.click(claim(now, OPPORTUNITY) as HTMLElement);
    now = prompt('Dagger attack');
    expect(pressed(claim(now, OPPORTUNITY) as HTMLElement)).toBe(true);
    expect(pressed(claim(now, OFF_HAND) as HTMLElement)).toBe(false);
    fireEvent.click(claim(now, OFF_HAND) as HTMLElement);
    now = prompt('Dagger (off hand) attack');
    expect(pressed(claim(now, OPPORTUNITY) as HTMLElement)).toBe(false);
    expect(pressed(claim(now, OFF_HAND) as HTMLElement)).toBe(true);
  });

  it('spends the bonus action, drops the modifier from its damage and ends the Attack action', async () => {
    const sheet = await renderSheet(warrior(['Dagger']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Dagger'));
    press(prompt('Dagger attack'), OFF_HAND);
    nextFaces(15);
    press(prompt('Dagger (off hand) attack'), 'Roll');
    expect(rolls()[0]?.label).toBe('Dagger (off hand) attack');
    expect(rolls()[0]?.meta?.attack).toMatchObject({ of: 'Dagger', offHand: true });
    expect((await sheet.history())[0]).toBe('Off-hand attack with Dagger');
    const saved = await sheet.saved();
    expect(saved.play.turn).toMatchObject({ bonus: true, action: false });
    expect(saved.play.turn?.attacks).toBeUndefined();
    // No attack of the Attack action follows a bonus action's.
    expect(nextAttack()).toBeNull();

    nextFaces();
    fireEvent.click(button('Damage · 1d4'));
    const damage = prompt('Dagger piercing damage (off hand)');
    // The prompt keeps the claim, which can be taken back.
    expect(pressed(claim(damage, OFF_HAND) as HTMLElement)).toBe(true);
    expect(damage.textContent).toContain('No STR (off hand)');
    nextFaces(3);
    press(damage, 'Roll');
    expect(mods(rolls()[0])).toEqual([]);
  });

  it('says so when the bonus action is used already', async () => {
    await renderSheet(
      warrior(['Dagger'], {}, (d) => {
        d.play.turn = { action: false, bonus: true, reaction: false };
      }),
      world,
    );
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Dagger'));
    expect(claim(prompt('Dagger attack'), OFF_HAND)?.getAttribute('aria-label')).toContain(
      'Takes your bonus action, which is used this turn already',
    );
  });

  it('keeps the modifier with Two-Weapon Fighting', async () => {
    await renderSheet(warrior(['Dagger'], { feats: ['Two-Weapon Fighting'] }), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Dagger'));
    const off = claim(prompt('Dagger attack'), OFF_HAND);
    expect(off?.getAttribute('aria-label')).toBe('Off-hand, bonus action: Takes your bonus action');
    press(prompt('Dagger attack'), OFF_HAND);
    nextFaces(15);
    press(prompt('Dagger (off hand) attack'), 'Roll');
    expect(button('Damage · 1d4+3')).toBeTruthy();
  });

  it('keeps it with Two-Weapon Fighting picked as a class picks a fighting style', async () => {
    const style: DataEntity = {
      name: 'Two-Weapon Fighting',
      source: 'TST',
      featureType: ['FS:T'],
      entries: ['You can add your ability modifier to the damage of the other attack.'],
    };
    await renderSheet(
      warrior(['Dagger'], {}, (d) => {
        d.choices['class:warrior|tst:optfeature:FS:T'] = ['two-weapon fighting|tst'];
      }),
      { extra: { ...world.extra, optionalfeature: [style] } },
    );
    render(<RollToast />);
    nextFaces();
    fireEvent.click(screen.getByTitle('Dagger piercing damage'));
    press(prompt('Dagger piercing damage'), OFF_HAND);
    expect(prompt('Dagger piercing damage (off hand)').textContent).toContain('1d4+3 piercing');
  });

  it('keeps damage the player put on the weapon through a change of mode or hand', async () => {
    await renderSheet(warrior(['Handaxe']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(screen.getByTitle('Handaxe slashing damage'));
    const group = prompt('Handaxe slashing damage');
    press(group, 'Add damage');
    const form = within(group).getByRole('group', { name: 'Add damage' });
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Basic Poison' } });
    fireEvent.change(within(form).getByLabelText('Dice'), { target: { value: '1d4' } });
    fireEvent.change(within(form).getByLabelText('Damage type'), { target: { value: 'poison' } });
    press(form, 'Next hit');
    press(form, 'Add');
    const poison = /^\+d4 poison Basic Poison, next hit/;
    pick(group, 'Thrown · 20/60 ft.');
    const thrown = prompt('Handaxe slashing damage (thrown)');
    expect(pressed(within(thrown).getByRole('button', { name: poison }))).toBe(true);
    press(thrown, OFF_HAND);
    const off = prompt('Handaxe slashing damage (thrown, off hand)');
    expect(pressed(within(off).getByRole('button', { name: poison }))).toBe(true);
  });

  it('toggles in the damage prompt, rebuilding its dice', async () => {
    await renderSheet(warrior(['Handaxe']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(screen.getByTitle('Handaxe slashing damage'));
    let group = prompt('Handaxe slashing damage');
    expect(group.textContent).toContain('1d6+3 slashing');
    press(group, OFF_HAND);
    group = prompt('Handaxe slashing damage (off hand)');
    expect(group.textContent).toContain('1d6 slashing');
    pick(group, 'Thrown · 20/60 ft.');
    group = prompt('Handaxe slashing damage (thrown, off hand)');
    press(group, OFF_HAND);
    expect(prompt('Handaxe slashing damage (thrown)')).toBeTruthy();
  });
});

describe('who may attack in the off hand', () => {
  it('needs a light melee weapon in 2014, or Dual Wielder, and never two-handed', async () => {
    await renderSheet(
      warrior(['Spear', 'Hand Crossbow'], { feats: ['Dual Wielder (Strength)'] }),
      world,
    );
    render(<RollToast />);
    nextFaces();
    // Dual Wielder, under any name its file gives it: a spear in one hand.
    fireEvent.click(attack('Spear'));
    expect(claim(prompt('Spear attack'), OFF_HAND)).not.toBeNull();
    pick(prompt('Spear attack'), '2H · 1d8 (two-handed)');
    expect(claim(prompt('Spear (two-handed) attack'), OFF_HAND)).toBeNull();
    // Thrown, it is still in the off hand.
    pick(prompt('Spear (two-handed) attack'), 'Thrown · 20/60');
    expect(claim(prompt('Spear (thrown) attack'), OFF_HAND)).not.toBeNull();
    press(prompt('Spear (thrown) attack'), 'Cancel this roll');
    // A 2014 hand crossbow is no melee weapon.
    fireEvent.click(attack('Hand Crossbow'));
    expect(claim(prompt('Hand Crossbow attack'), OFF_HAND)).toBeNull();
  });

  it('takes any light weapon in 2024, a hand crossbow too', async () => {
    await renderSheet(warrior(['Hand Crossbow'], { rules: '2024' }), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Hand Crossbow'));
    expect(claim(prompt('Hand Crossbow attack'), OFF_HAND)).not.toBeNull();
    press(prompt('Hand Crossbow attack'), 'Cancel this roll');
    // Its damage prompt offers Off-hand with no mode control: it has one way to attack.
    fireEvent.click(screen.getByTitle('Hand Crossbow piercing damage'));
    const group = prompt('Hand Crossbow piercing damage');
    expect(within(group).queryByRole('group', { name: 'Weapon mode' })).toBeNull();
    press(group, OFF_HAND);
    expect(prompt('Hand Crossbow piercing damage (off hand)').textContent).toContain(
      '1d6 piercing',
    );
  });

  it('keeps the modifier on a 2024 hand crossbow with Crossbow Expert', async () => {
    await renderSheet(
      warrior(['Hand Crossbow'], { rules: '2024', feats: ['Crossbow Expert'] }),
      world,
    );
    render(<RollToast />);
    nextFaces();
    fireEvent.click(screen.getByTitle('Hand Crossbow piercing damage'));
    press(prompt('Hand Crossbow piercing damage'), OFF_HAND);
    expect(prompt('Hand Crossbow piercing damage (off hand)').textContent).toContain(
      '1d6+3 piercing',
    );
  });

  it('takes Dual Wielder for any 2024 melee weapon, as Dual Wielder alone too', async () => {
    await renderSheet(warrior(['Longsword'], { rules: '2024', feats: ['Dual Wielder'] }), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attack('Longsword'));
    expect(claim(prompt('Longsword attack'), OFF_HAND)).not.toBeNull();
  });
});

describe('Nick', () => {
  it('makes the off-hand attack part of the Attack action, spending no bonus action', async () => {
    const sheet = await renderSheet(warrior(['Nick Knife'], { rules: '2024' }), world);
    render(<RollToast />);
    // The first attack of the Attack action, missed.
    nextFaces(1);
    fireEvent.click(attack('Nick Knife'));
    press(prompt('Nick Knife attack'), 'Roll');
    expect(nextAttack()?.textContent).toContain('Attack 2 of 2');

    nextFaces(1);
    fireEvent.click(attack('Nick Knife'));
    const group = prompt('Nick Knife attack');
    expect(claim(group, OFF_HAND)?.getAttribute('aria-label')).toMatch(
      /^Off-hand, Nick: Nick makes it part of your Attack action, not your bonus action/,
    );
    press(group, OFF_HAND);
    press(prompt('Nick Knife (off hand) attack'), 'Roll');
    expect((await sheet.history())[0]).toBe('Off-hand attack with Nick Knife (Nick)');
    const saved = await sheet.saved();
    expect(saved.play.turn).toMatchObject({ action: true, attackAction: true, bonus: false });
    // It counts no attack of the action: the second is still to make.
    expect(saved.play.turn?.attacks).toBe(1);
    expect(nextAttack()?.textContent).toContain('Attack 2 of 2');
  });
});

describe('a smite on a throw', () => {
  /** A 2014 smite: its next hit with a melee weapon attack, which a throw is not. */
  const burningSmite: DataEntity = {
    name: 'Burning Smite',
    source: 'TST',
    level: 1,
    school: 'V',
    time: [{ number: 1, unit: 'bonus' }],
    range: { type: 'point', distance: { type: 'self' } },
    duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
    entries: [
      "The next time you hit a creature with a melee weapon attack during the spell's duration, your weapon flares, and the attack deals an extra {@damage 1d6} fire damage to the target.",
    ],
  };
  /** A 2024 smite: cast after a hit with a Melee weapon, which a thrown one still is. */
  const searingStrike: DataEntity = {
    name: 'Searing Strike',
    source: 'TST',
    level: 1,
    school: 'V',
    time: [
      {
        number: 1,
        unit: 'bonus',
        condition:
          'which you take immediately after hitting a target with a Melee weapon or an Unarmed Strike',
      },
    ],
    range: { type: 'point', distance: { type: 'self' } },
    entries: [
      'As you hit the target, it takes an extra {@damage 1d6} Fire damage from the attack.',
    ],
  };
  const caster = (spell: string, rules: '2014' | '2024') => {
    const doc = sorcerer();
    doc.rulesVersion = rules;
    doc.spellcasting = { 'sorcerer|tst': { known: [ref(spell)], prepared: [ref(spell)] } };
    doc.equipment = carried('Dagger');
    return doc;
  };

  it('leaves a 2014 smite off a thrown weapon’s damage', async () => {
    const doc = caster('Burning Smite', '2014');
    doc.play.concentratingOn = { label: 'Burning Smite', level: 1 };
    await renderSheet(doc, { extra: { spell: [burningSmite] } });
    render(<RollToast />);
    nextFaces();
    fireEvent.click(screen.getByTitle('Dagger piercing damage'));
    let group = prompt('Dagger piercing damage');
    expect(within(group).queryByRole('button', { name: /Burning Smite/ })).not.toBeNull();
    pick(group, 'Thrown · 20/60 ft.');
    group = prompt('Dagger piercing damage (thrown)');
    expect(within(group).queryByRole('button', { name: /Burning Smite/ })).toBeNull();
  });

  it('offers a 2024 smite on a thrown melee weapon’s damage', async () => {
    await renderSheet(caster('Searing Strike', '2024'), { extra: { spell: [searingStrike] } });
    render(<RollToast />);
    nextFaces();
    fireEvent.click(screen.getByTitle('Dagger piercing damage'));
    pick(prompt('Dagger piercing damage'), 'Thrown · 20/60 ft.');
    const group = prompt('Dagger piercing damage (thrown)');
    expect(within(group).queryByRole('button', { name: /^Searing Strike, spell/ })).not.toBeNull();
  });
});

describe('the damage prompt left as it is', () => {
  it('keeps a plain weapon’s prompt without a mode control', async () => {
    await renderSheet(warrior(['Shortbow']), world);
    render(<RollToast />);
    nextFaces();
    act(() => {
      fireEvent.click(screen.getByTitle('Shortbow piercing damage'));
    });
    const group = prompt('Shortbow piercing damage');
    expect(within(group).queryByRole('group', { name: 'Weapon mode' })).toBeNull();
    expect(claim(group, OFF_HAND)).toBeNull();
  });
});
