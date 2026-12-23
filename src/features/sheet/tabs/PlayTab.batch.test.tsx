// @vitest-environment jsdom
// Attacks rolled all at once, through the real sheet and the roll toast: the
// prompt's "Roll all at once" switch (on to start under the setting), which an
// opportunity attack or the off hand takes out; a count of up to N targets; the
// hit picker, a crit picked to start; the hits' damage, each hit's own; and
// what a batch pays and marks once: a spell's slot, the Attack action's
// attacks, Flurry of Blows' Ki and bonus action.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterDoc, DataEntity } from '@/engine/types';
import { setMultiAttackBatch } from '@/lib/multiAttackPref';
import { setQuickRoll } from '@/lib/quickRoll';
import { attackVolleyStore } from '@/stores/attackVolley';
import { characterSessionStore } from '@/stores/characterSession';
import { heldRollStore } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { RollToast } from '@/ui/RollToast';
import {
  classEntry,
  left,
  notice,
  renderSheet,
  resetSheetHarness,
  sorcerer,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';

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
  setQuickRoll(false);
  setMultiAttackBatch(false);
  await resetSheetHarness();
  attackVolleyStore.setState({ volleys: {} });
  heldRollStore.setState({ batch: null });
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
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole('button', { name })).toBeNull();
const prompt = (label: RegExp) => screen.getByRole('group', { name: label });
const press = (el: HTMLElement, name: string | RegExp) =>
  fireEvent.click(within(el).getByRole('button', { name }));
const pill = (el: HTMLElement) => within(el).queryByRole('button', { name: /^Roll all at once/ });
const thePill = (el: HTMLElement) => within(el).getByRole('button', { name: /^Roll all at once/ });
const picker = () => screen.getByRole('group', { name: 'Select hits' });
const row = (name: RegExp) => within(picker()).getByRole('button', { name });
const pressed = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true';
const play = () => characterSessionStore.getState().doc?.play;

const scorchingRay: DataEntity = {
  name: 'Scorching Ray',
  source: 'TST',
  level: 2,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: [
    'You create three rays of fire and hurl them at targets within range. You can hurl them at one target or several.',
    'Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} fire damage.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'At Higher Levels',
      entries: [
        'When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray for each slot level above 2nd.',
      ],
    },
  ],
};

const steelWind: DataEntity = {
  name: 'Steel Wind Strike',
  source: 'TST',
  level: 5,
  school: 'C',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['M'],
  entries: [
    'You flourish the weapon used in the casting and then vanish to strike like the wind. Choose up to five creatures you can see within range. Make a melee spell attack against each target. On a hit, a target takes {@damage 6d10} force damage.',
  ],
};

const eldritchBlast: DataEntity = {
  name: 'Eldritch Blast',
  source: 'TST',
  level: 0,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: [
    'A beam of crackling energy streaks toward a creature within range. Make a ranged spell attack against the target. On a hit, the target takes {@damage 1d10} force damage.',
    'The spell creates more than one beam when you reach higher levels: two beams at 5th level, three beams at 11th level, and four beams at 17th level. You can direct the beams at the same target or at different ones. Make a separate attack roll for each beam.',
  ],
};

const jims: DataEntity = {
  name: "Jim's Magic Missile",
  source: 'TST',
  level: 1,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: [
    'You create three twisting, whistling, hypoallergenic, gluten-free darts of magical force. Each dart targets a creature of your choice that you can see within range. Make a ranged spell attack for each missile. On a hit, a missile deals {@damage 2d4} force damage to its target.',
    'If the attack roll scores a critical hit, the target of that missile takes {@damage 5d4} force damage instead of you rolling damage twice for a critical hit. If the attack roll for any missile is a 1, all missiles miss their targets and blow up in your face, dealing 1 force damage per missile to you.',
  ],
};

const world = { extra: { spell: [scorchingRay, steelWind, eldritchBlast, jims] } };

/** The harness's sorcerer of `level` knowing `spells`. */
function caster(spells: string[], level = 5) {
  const doc = sorcerer(level);
  const refs = spells.map((name) => ({ name, source: 'TST' }));
  doc.spellcasting = { 'sorcerer|tst': { known: refs, prepared: refs } };
  return doc;
}

const chip = (spell: string) => screen.getByTitle(`${spell} spell attack`);

describe('a spell of several attack rolls, all at once', () => {
  it('starts on under the setting, spends one slot, and picks the natural 20 to start', async () => {
    setMultiAttackBatch(true);
    const h = await renderSheet(caster(['Scorching Ray']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Scorching Ray'));
    const ask = prompt(/^Scorching Ray spell attack, choose and roll$/);
    expect(pressed(thePill(ask))).toBe(true);
    expect(thePill(ask).getAttribute('aria-label')).toBe('Roll all at once, 3 rays');
    expect(ask.textContent).toContain('Pays once for all 3 rays.');
    press(ask, '3rd level slot, 2 left');
    expect(within(ask).getByRole('button', { name: 'Roll 4 rays' })).toBeTruthy();
    press(ask, '2nd level slot, 3 left');

    // Ray 1 a natural 20, ray 2 a 12, ray 3 a natural 1.
    nextFaces(20, 12, 1);
    press(ask, 'Roll 3 rays');
    expect(left('Level 2 slot')).toBe(2);
    expect(rolls()).toHaveLength(3);
    expect(attackVolleyStore.getState().volleys).toEqual({});
    expect((await h.history()).filter((l) => l.startsWith('Cast Scorching Ray'))).toHaveLength(1);

    const one = row(/^Ray 1, /);
    expect(one.getAttribute('aria-label')).toBe('Ray 1, 26, Natural 20!');
    expect(pressed(one)).toBe(true);
    const two = row(/^Ray 2, /);
    expect(pressed(two)).toBe(false);
    expect(picker().textContent).not.toContain('Miss');
    // A natural 1 says so in full red, and can still be picked.
    const three = row(/^Ray 3, /);
    const nat1 = within(three).getByText('Natural 1');
    expect(nat1.className).toContain('text-danger');
    expect(nat1.className).not.toMatch(/ink-faint|opacity/);
    expect(three.hasAttribute('disabled')).toBe(false);

    fireEvent.click(two);
    const roll = button('Roll 2d6 · 2 hits, 1 critical');
    // Ray 1's crit rolls 4d6, ray 2's 2d6.
    nextFaces(1, 2, 3, 4, 5, 6);
    fireEvent.click(roll);
    const dealt = screen.getByRole('group', { name: 'Scorching Ray damage, damage' });
    expect(dealt.textContent).toContain('Before resistances');
    expect(within(dealt).getByText('21')).toBeTruthy();
    expect(rolls()).toHaveLength(5);
  });

  it('starts off by default, and the switch rolls them all for this cast', async () => {
    await renderSheet(caster(['Scorching Ray']), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Scorching Ray'));
    const ask = prompt(/^Scorching Ray spell attack, choose and roll$/);
    expect(pressed(thePill(ask))).toBe(false);
    expect(within(ask).getByRole('button', { name: 'Roll 1 of 3' })).toBeTruthy();
    fireEvent.click(thePill(ask));
    nextFaces(5, 6, 7);
    press(ask, 'Roll 3 rays');
    // None crit: none picked, and All missed closes.
    expect([row(/^Ray 1/), row(/^Ray 2/), row(/^Ray 3/)].some(pressed)).toBe(false);
    fireEvent.click(button('All missed'));
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
    expect(left('Level 2 slot')).toBe(2);
  });

  it('counts up to five targets with a stepper, and says each target’s damage apart', async () => {
    setMultiAttackBatch(true);
    await renderSheet(caster(['Steel Wind Strike'], 9), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Steel Wind Strike'));
    const ask = prompt(/^Steel Wind Strike spell attack, choose and roll$/);
    expect(ask.textContent).toContain('Targets (up to 5)');
    const fewer = within(ask).getByRole('button', { name: 'Fewer targets' });
    expect(fewer.textContent).toBe('−');
    expect(fewer.className).toContain('size-11');
    expect(within(ask).getByRole('button', { name: 'More targets' })).toBeTruthy();
    fireEvent.click(fewer);
    fireEvent.click(fewer);
    nextFaces(12, 13, 14);
    press(ask, 'Roll 3 targets');
    expect(rolls()).toHaveLength(3);
    fireEvent.click(row(/^Target 1/));
    fireEvent.click(row(/^Target 3/));
    nextFaces(1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2);
    fireEvent.click(button('Roll 6d10 · 2 hits'));
    const dealt = screen.getByRole('group', { name: '2 targets hit, damage' });
    expect(dealt.textContent).not.toContain('Before resistances');
    expect(within(dealt).getByText('6')).toBeTruthy();
    expect(within(dealt).getByText('12')).toBeTruthy();
  });

  it("rolls Jim's Magic Missile all at once, the setting off, and says why", async () => {
    await renderSheet(caster(["Jim's Magic Missile"]), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip("Jim's Magic Missile"));
    const ask = prompt(/^Jim's Magic Missile spell attack, choose and roll$/);
    // No switch: every missile rolls first.
    expect(pill(ask)).toBeNull();
    expect(within(ask).getByRole('button', { name: 'Roll 3 darts' })).toBeTruthy();
    expect(ask.textContent).toContain('Pays once for all 3 darts.');
    expect(ask.textContent).toContain(
      'All darts roll first: a 1 on any dart makes every dart miss.',
    );
  });

  it("misfires Jim's Magic Missile on a 1, and one tap takes the force damage", async () => {
    const doc = caster(["Jim's Magic Missile"]);
    doc.play.hpInitialized = true;
    doc.play.currentHp = 20;
    doc.play.concentratingOn = { label: 'Bless', level: 1 };
    await renderSheet(doc, world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip("Jim's Magic Missile"));
    // A natural 20 and a natural 1: the 1 makes every missile miss.
    nextFaces(20, 12, 1);
    press(prompt(/^Jim's Magic Missile spell attack, choose and roll$/), 'Roll 3 darts');
    expect(rolls()).toHaveLength(3);
    // Nothing starts picked, the natural 20 included.
    expect([row(/^Dart 1/), row(/^Dart 2/), row(/^Dart 3/)].some(pressed)).toBe(false);
    const misfire = screen.getByRole('group', {
      name: "Jim's Magic Missile spell attack, all missed",
    });
    expect(misfire.textContent).toContain(
      'A dart rolled a 1: all 3 darts miss and deal 3 force damage to you.',
    );
    expect(misfire.textContent).not.toMatch(/miss!|you!/);
    expect(within(misfire).getByRole('button', { name: 'All missed' })).toBeTruthy();
    const take = within(misfire).getByRole('button', { name: 'Take 3 force damage' });
    expect(take.className).toContain('bg-danger-fill');
    take.focus();
    nextFaces();
    fireEvent.click(take);
    expect(play()?.currentHp).toBe(17);
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
    // The hit asks for the concentration save, which keeps the focus.
    const save = await screen.findByRole('group', { name: /^Concentration save \(DC 10\)/ });
    expect(document.activeElement).not.toBe(chip("Jim's Magic Missile"));
    expect(save.contains(document.activeElement)).toBe(true);
  });

  it("rolls a critical missile's 5d4 in place of the doubled 2d4", async () => {
    await renderSheet(caster(["Jim's Magic Missile"]), world);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip("Jim's Magic Missile"));
    nextFaces(20, 5, 6);
    press(prompt(/^Jim's Magic Missile spell attack, choose and roll$/), 'Roll 3 darts');
    expect(pressed(row(/^Dart 1, /))).toBe(true);
    nextFaces(1, 2, 3, 4, 1);
    fireEvent.click(button('Roll 2d4 · 1 hit, 1 critical'));
    const crit = rolls()[0];
    expect(crit?.expr).toBe('5d4');
    expect(crit?.total).toBe(11);
    expect(crit?.meta?.critical).toBe(true);
    expect(crit?.meta?.critReplaced).toBe(true);
  });
});

const bladeOfDisaster: DataEntity = {
  name: 'Blade of Disaster',
  source: 'TST',
  level: 9,
  school: 'C',
  time: [{ number: 1, unit: 'bonus' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  spellAttack: ['M'],
  entries: [
    'You create a blade-shaped planar rift about 3 feet long in an unoccupied space you can see within range. The blade lasts for the duration. When you cast this spell, you can make up to two melee spell attacks with the blade, each one against a creature, loose object, or structure within 5 feet of the blade. On a hit, the target takes {@damage 4d12} force damage. This attack scores a critical hit if the number on the {@dice d20} is 18 or higher. On a critical hit, the blade deals an extra {@damage 8d12} force damage (for a total of {@damage 12d12} force damage).',
    'As a bonus action on your turn, you can move the blade up to 30 feet to an unoccupied space you can see and then make up to two melee spell attacks with it again.',
  ],
};

describe('Blade of Disaster, held in concentration', () => {
  it('counts up to two attacks, crits on an 18, and rolls 12d12 for it', async () => {
    setMultiAttackBatch(true);
    const doc = caster(['Blade of Disaster'], 17);
    doc.play.concentratingOn = { label: 'Blade of Disaster', level: 9 };
    await renderSheet(doc, { extra: { spell: [bladeOfDisaster] } });
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip('Blade of Disaster'));
    const ask = prompt(/^Blade of Disaster spell attack, choose and roll$/);
    expect(ask.textContent).toContain('Attacks (up to 2)');
    expect(within(ask).getByRole('button', { name: 'Fewer attacks' })).toBeTruthy();
    nextFaces(18, 4);
    press(ask, 'Roll 2 attacks');
    const one = row(/^Attack 1, /);
    expect(one.getAttribute('aria-label')).toMatch(/Critical$/);
    expect(pressed(one)).toBe(true);
    expect(pressed(row(/^Attack 2, /))).toBe(false);
    nextFaces(...Array.from({ length: 12 }, () => 1));
    fireEvent.click(button('Roll 4d12 · 1 hit, 1 critical'));
    expect(rolls()[0]?.expr).toBe('12d12');
    expect(rolls()[0]?.total).toBe(12);
  });

  it('rolls one attack at a Quick Roll tap, leaving the second to the player', async () => {
    setQuickRoll(true);
    setMultiAttackBatch(true);
    const doc = caster(['Blade of Disaster'], 17);
    doc.play.concentratingOn = { label: 'Blade of Disaster', level: 9 };
    await renderSheet(doc, { extra: { spell: [bladeOfDisaster] } });
    render(<RollToast />);
    nextFaces(10);
    fireEvent.click(chip('Blade of Disaster'));
    expect(rolls()).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
    expect(button(/^Next attack/)).toBeTruthy();
  });
});

describe("a cantrip's beams", () => {
  it('roll all at once with a tap under Quick Roll, straight into the hit picker', async () => {
    setQuickRoll(true);
    setMultiAttackBatch(true);
    const h = await renderSheet(caster(['Eldritch Blast']), world);
    render(<RollToast />);
    nextFaces(19, 4);
    fireEvent.click(chip('Eldritch Blast'));
    expect(screen.queryByRole('group', { name: /, choose and roll$/ })).toBeNull();
    expect(rolls()).toHaveLength(2);
    expect(row(/^Beam 1, /)).toBeTruthy();
    expect(row(/^Beam 2, /)).toBeTruthy();
    expect((await h.history()).filter((l) => l.startsWith('Cast Eldritch Blast'))).toHaveLength(1);
    noButton(/^Next beam/);
  });

  it('keep the beams a grant’s use paid for on the row, until End', async () => {
    const doc = testCharacter('Ilsa', [classEntry('Warrior', 5)]);
    doc.equipment = [
      {
        id: 'e0',
        ref: { name: 'Blast Charm', source: 'TST' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    await renderSheet(doc, {
      extra: {
        spell: [eldritchBlast],
        item: [
          {
            name: 'Blast Charm',
            source: 'TST',
            type: 'RG',
            rarity: 'rare',
            additionalSpells: [
              { ability: 'cha', innate: { _: { daily: { '1': ['eldritch blast|tst'] } } } },
            ],
            entries: ['Blast Charm.'],
          },
        ],
      },
    });
    render(<RollToast />);
    nextFaces();
    // The item writes its name lowercase; the row shows the spell's own.
    fireEvent.click(screen.getByTitle('Eldritch Blast spell attack'));
    nextFaces(3);
    press(prompt(/^Eldritch Blast spell attack, choose and roll$/), 'Roll');
    expect(Object.values(attackVolleyStore.getState().volleys)).toMatchObject([
      { made: 1, total: 2, unit: 'beam' },
    ]);
    act(() => {
      rollLogStore.getState().clear();
    });
    expect(button('End Eldritch Blast')).toBeTruthy();
  });
});

/** A warrior with STR 16 (+3) and a longsword in hand. */
function fighter(level: number) {
  const doc = testCharacter('Grog', [classEntry('Warrior', level)], { str: 16, con: 14 });
  doc.play.currentHp = 20;
  doc.play.hpInitialized = true;
  doc.equipment = [
    { id: 'e1', ref: { name: 'Longsword', source: 'TST' }, qty: 1, equipped: true, attuned: false },
  ];
  return doc;
}
const warrior = makeTestContext().get('class', 'Warrior', 'TST') as DataEntity & {
  classFeatures: string[];
};
/** A warrior whose class gives a third attack at 11th level. */
const veteranWorld = {
  extra: {
    class: [
      { ...warrior, classFeatures: [...warrior.classFeatures, 'Extra Attack (2)|Warrior|TST|11'] },
    ],
    classFeature: [
      {
        name: 'Extra Attack (2)',
        source: 'TST',
        className: 'Warrior',
        classSource: 'TST',
        level: 11,
        entries: ['Attack three times.'],
      },
    ],
  },
};
const attackChip = () => screen.getByTitle('Longsword attack');
const attackPrompt = () => prompt(/^Longsword attack, choose and roll$/);

describe("an Attack action's attacks, all at once", () => {
  it('rolls both attacks of Extra Attack, counted in one change and one line', async () => {
    setMultiAttackBatch(true);
    const h = await renderSheet(fighter(5));
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attackChip());
    const ask = attackPrompt();
    expect(thePill(ask).getAttribute('aria-label')).toBe('Roll all at once, 2 attacks');
    nextFaces(15, 9);
    press(ask, 'Roll 2 attacks');
    expect(rolls()).toHaveLength(2);
    expect((await h.saved()).play.turn).toMatchObject({
      action: true,
      attackAction: true,
      attacks: 2,
    });
    expect((await h.history())[0]).toBe('Attacked with Longsword (2 attacks)');
    expect(row(/^Attack 1, /)).toBeTruthy();
  });

  it('takes the batch out for an opportunity attack, and Roll makes one', async () => {
    setMultiAttackBatch(true);
    await renderSheet(fighter(5));
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attackChip());
    const ask = attackPrompt();
    press(ask, /^Opportunity attack/);
    expect(pill(ask)).toBeNull();
    nextFaces(15);
    press(ask, 'Roll');
    expect(rolls()).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });

  it('offers the two attacks left after one swing at 11th level', async () => {
    setMultiAttackBatch(true);
    await renderSheet(fighter(11), veteranWorld);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(attackChip());
    // One swing alone first.
    fireEvent.click(thePill(attackPrompt()));
    nextFaces(1);
    press(attackPrompt(), 'Roll');
    expect(play()?.turn?.attacks).toBe(1);
    nextFaces();
    fireEvent.click(button(/^Next attack/));
    const ask = attackPrompt();
    expect(thePill(ask).getAttribute('aria-label')).toBe('Roll all at once, 2 attacks');
    nextFaces(10, 11);
    press(ask, 'Roll 2 attacks');
    expect(play()?.turn?.attacks).toBe(3);
  });

  it('rolls one attack with a Quick Roll tap, the setting on or not', async () => {
    setQuickRoll(true);
    setMultiAttackBatch(true);
    await renderSheet(fighter(5));
    render(<RollToast />);
    nextFaces(12);
    fireEvent.click(attackChip());
    expect(rolls()).toHaveLength(1);
    expect(play()?.turn?.attacks).toBe(1);
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });
});

describe('Flurry of Blows, all at once', () => {
  const monk = makeTestContext().get('class', 'Monk', 'TST') as DataEntity & {
    classFeatures: string[];
  };
  const flurry: DataEntity = {
    name: 'Flurry of Blows',
    source: 'PHB',
    className: 'Monk',
    classSource: 'TST',
    level: 2,
    entries: [
      'Immediately after you take the Attack action on your turn, you can spend 1 ki point to make two unarmed strikes as a bonus action.',
    ],
  };
  const monkWorld = {
    extra: {
      class: [
        { ...monk, classFeatures: [...monk.classFeatures, 'Flurry of Blows|Monk|TST|2|PHB'] },
      ],
      classFeature: [flurry],
    },
  };
  const monkDoc = (level: number, rules: CharacterDoc['rulesVersion']) => {
    const doc = testCharacter('Kai', [classEntry('Monk', level)], { dex: 16, wis: 14 });
    doc.rulesVersion = rules;
    doc.play.hpInitialized = true;
    doc.play.currentHp = 20;
    return doc;
  };
  const kiUsed = () => play()?.resources.find((r) => r.key === 'ki')?.used ?? 0;

  it.each([
    [5, '2014' as const, 2],
    [10, '2024' as const, 3],
  ])('rolls a level %i (%s) Monk’s strikes at once, paying once', async (level, rules, n) => {
    setMultiAttackBatch(true);
    await renderSheet(monkDoc(level, rules), monkWorld);
    render(<RollToast />);
    nextFaces();
    fireEvent.click(button('Use Flurry of Blows'));
    const ask = prompt(/^Unarmed Strike attack, Flurry of Blows 1 of \d, choose and roll$/);
    expect(thePill(ask).getAttribute('aria-label')).toBe(`Roll all at once, ${String(n)} strikes`);
    expect(ask.textContent).toContain(`Once for all ${String(n)} strikes.`);
    nextFaces(...Array.from({ length: n }, () => 8));
    press(ask, `Roll ${String(n)} strikes`);
    expect(rolls()).toHaveLength(n);
    expect(kiUsed()).toBe(1);
    expect(play()?.turn?.bonus).toBe(true);
    expect(play()?.turn?.action ?? false).toBe(false);
    expect(play()?.turn?.attacks).toBeUndefined();
    expect(attackVolleyStore.getState().volleys).toEqual({});
    expect(row(/^Strike 1, /)).toBeTruthy();
  });
});

describe("Jim's Magic Missile on the Spells tab", () => {
  const misfire = async (hp: number) => {
    const doc = caster(["Jim's Magic Missile"]);
    doc.play.hpInitialized = true;
    doc.play.currentHp = hp;
    doc.play.concentratingOn = { label: 'Bless', level: 1 };
    const h = await renderSheet(doc, world);
    await h.tab('Spells');
    render(<RollToast />);
    nextFaces();
    fireEvent.click(chip("Jim's Magic Missile"));
    nextFaces(1, 12, 9);
    press(prompt(/^Jim's Magic Missile spell attack, choose and roll$/), 'Roll 3 darts');
    fireEvent.click(button('Take 3 force damage'));
  };

  it('takes the misfire in one tap, and says the concentration save it owes', async () => {
    await misfire(20);
    expect(play()?.currentHp).toBe(17);
    expect(notice()).toBe(
      'Took 3 force damage: 17 HP. Roll a Concentration save (DC 10) for Bless',
    );
  });

  it('knocks the caster out at 0, which ends their concentration', async () => {
    await misfire(2);
    expect(play()?.currentHp).toBe(0);
    expect(play()?.concentratingOn).toBeUndefined();
    expect(notice()).toMatch(/^Took 3 force damage: 0 HP/);
  });
});

describe('a critical hit with dice of its own, under Quick Roll', () => {
  const ruin: DataEntity = {
    name: 'Ruin Bolt',
    source: 'TST',
    level: 0,
    school: 'V',
    time: [{ number: 1, unit: 'action' }],
    spellAttack: ['R'],
    entries: ['A bolt deals {@damage 1d10} force damage.'],
    castGuidance: { v: 1, spellAttack: { critFrom: 19, critDice: '3d10' } },
  };

  it('offers its own dice after a tap that crits on a 19', async () => {
    setQuickRoll(true);
    await renderSheet(caster(['Ruin Bolt']), { extra: { spell: [ruin] } });
    render(<RollToast />);
    nextFaces(19);
    fireEvent.click(chip('Ruin Bolt'));
    expect(rolls()[0]?.meta?.attack?.crit).toBe(true);
    expect(button('Damage · 3d10')).toBeTruthy();
    noButton('Damage · 2d10');
  });
});
