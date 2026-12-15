// @vitest-environment jsdom
// The roll prompt (the rolls canvas, picked 2026-11-09): a d20 test waits,
// unrolled, then lands under the prompt's choices.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roll } from '@/dice/roll';
import type { RollOffer, RollResult } from '@/dice/types';
import type { WeaponMode } from '@/lib/weaponModePref';
import { d20Ask, type TurnExtra } from '@/ui/d20Tests';
import { getAnnouncerState, resetAnnouncer } from './announcer';
import {
  attackInPlay,
  cancelHeld,
  critDice,
  type DamageAsk,
  damageFrom,
  declareHeld,
  followUpStore,
  heldRollStore,
  installHeldRoll,
  namedFirst,
  nameHeldDie,
  resetHeldRoll,
  rollFrom,
  rollHeld,
  setHeldDamageMode,
  setHeldMode,
  setHeldWeaponMode,
  spellDamageAsk,
  toggleHeldExtra,
  toggleHeldOffHand,
  toggleHeldRollIn,
  whenLanded,
} from './heldRoll';
import { rollLogStore } from './rollLog';
import { rollOffersStore } from './rollOffers';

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

const guidance: RollOffer = {
  dice: '1d4',
  source: 'Guidance',
  effectId: 'g1',
  once: true,
  ifFailed: false,
};
const bardic: RollOffer = {
  dice: '1d8',
  source: 'Bardic Inspiration',
  effectId: 'b1',
  once: true,
  ifFailed: false,
};
const failedBardic: RollOffer = { ...bardic, effectId: 'b2', ifFailed: true };

/** A check with Bless rolling in and one-use dice to offer. */
const check =
  (offers: RollOffer[] = [guidance, bardic], label = 'Athletics check') =>
  () =>
    d20Ask('1d20+3', {
      label,
      riders: {
        dice: [{ dice: '1d4', source: 'Bless' }],
        offers,
        advantage: [],
        disadvantage: [],
      },
    });

/** A Greataxe attack, with Bardic to offer. */
const swing = () =>
  d20Ask('1d20+7', {
    label: 'Greataxe attack',
    riders: { dice: [], offers: [bardic], advantage: [], disadvantage: [] },
    settlesOnNatural: true,
    attack: { by: 'c1', of: 'Greataxe' },
  });

/** Greataxe damage, doubled when the attack in play crit, as `RollChip` rolls it. */
const damage = (): RollResult =>
  roll('1d12+4', {
    label: 'Greataxe damage',
    kind: 'damage',
    ...(attackInPlay()?.crit === true ? { critical: true } : {}),
  });

const logged = () => rollLogStore.getState().rolls;
const held = () => heldRollStore.getState().held;
const spoken = () => getAnnouncerState().messages.map((m) => m.text);
const button = () => document.body.appendChild(document.createElement('button'));

// The app shell installs the roll-log subscription; each test installs it the same way.
let uninstall: () => void = () => undefined;

beforeEach(() => {
  resetAnnouncer();
  uninstall = installHeldRoll();
});

afterEach(() => {
  vi.restoreAllMocks();
  cancelHeld();
  rollLogStore.setState({ rolls: [], seq: 0 });
  rollOffersStore.setState({ spend: null, pay: null, expired: 0, before: false });
  followUpStore.setState({ offer: null });
  uninstall();
  resetHeldRoll();
  document.body.replaceChildren();
  resetAnnouncer();
});

describe('namedFirst', () => {
  it('takes one-use dice that do not wait for a failure', () => {
    expect(namedFirst(guidance)).toBe(true);
    expect(namedFirst(failedBardic)).toBe(false);
    expect(namedFirst({ ...guidance, once: false })).toBe(false);
  });

  it('leaves a flat bonus for once the d20 shows', () => {
    expect(namedFirst({ ...guidance, dice: '10', after: true })).toBe(false);
  });
});

describe('a feature’s own die, paid for', () => {
  const pay = {
    spends: [{ key: 'superiority-dice', max: 4, amount: 1 }],
    reaction: false,
    words: 'spends 1 Superiority Dice',
  };
  const ambush: RollOffer = {
    dice: '1d8',
    source: 'Maneuvers: Ambush',
    once: true,
    ifFailed: false,
    pay,
  };
  const guided: RollOffer = {
    dice: '10',
    source: 'Guided Strike',
    once: true,
    ifFailed: false,
    after: true,
    pay,
  };

  it('is paid as it rolls in, with nothing spent from the effects in play', () => {
    const paying = vi.fn(() => true);
    const spend = vi.fn();
    rollOffersStore.setState({ pay: paying, spend });
    rollFrom(button(), check([ambush, guidance]));
    nameHeldDie(0);
    nextFaces(9, 2, 5);
    rollHeld();
    const r = logged()[0];
    expect(r?.total).toBe(9 + 3 + 2 + 5);
    expect(r?.meta?.from).toEqual([
      { term: 2, source: 'Bless' },
      { term: 3, source: 'Maneuvers: Ambush' },
    ]);
    expect(r?.meta?.offers).toEqual([guidance]);
    expect(paying).toHaveBeenCalledTimes(1);
    expect(paying).toHaveBeenCalledWith(ambush, true);
    expect(spend).not.toHaveBeenCalled();
  });

  it('stays out of the roll when it cannot be paid now, or with no sheet to pay from', () => {
    const paying = vi.fn(() => false);
    rollOffersStore.setState({ pay: paying });
    rollFrom(button(), check([ambush]));
    nameHeldDie(0);
    nextFaces(9, 2);
    rollHeld();
    expect(logged()[0]?.total).toBe(9 + 3 + 2);
    expect(logged()[0]?.meta?.from).toEqual([{ term: 2, source: 'Bless' }]);
    expect(paying).toHaveBeenCalledWith(ambush, true);

    rollOffersStore.setState({ pay: null });
    rollFrom(button(), check([ambush]));
    nameHeldDie(0);
    nextFaces(9, 2);
    rollHeld();
    expect(logged()[0]?.total).toBe(9 + 3 + 2);
  });

  it('comes back after the roll under the house rule, which is for an effect’s die', () => {
    rollOffersStore.setState({ before: true });
    rollFrom(button(), check([ambush, guidance]));
    nextFaces(9, 2);
    rollHeld();
    expect(logged()[0]?.meta?.offers).toEqual([ambush]);
  });

  it('claims advantage only once it is paid for', () => {
    const lucky = () =>
      d20Ask('1d20+3', {
        label: 'Athletics check',
        riders: {
          dice: [],
          offers: [],
          advantage: [],
          disadvantage: [],
          declare: [{ source: 'Lucky', mode: 'adv', when: '', pay }],
        },
      });
    const paying = vi.fn(() => false);
    rollOffersStore.setState({ pay: paying });
    rollFrom(button(), lucky);
    declareHeld(0);
    nextFaces(4);
    rollHeld();
    expect(logged()[0]?.total).toBe(4 + 3);
    expect(paying).toHaveBeenCalledWith({ source: 'Lucky', pay }, true);

    paying.mockReturnValue(true);
    rollFrom(button(), lucky);
    declareHeld(0);
    nextFaces(4, 16);
    rollHeld();
    expect(logged()[0]?.total).toBe(16 + 3);
    expect(logged()[0]?.meta?.cue).toBe('Advantage: Lucky');
  });

  it('pays nothing when it is not added', () => {
    const paying = vi.fn();
    rollOffersStore.setState({ pay: paying });
    rollFrom(button(), check([ambush]));
    nextFaces(9, 2);
    rollHeld();
    expect(logged()[0]?.meta?.offers).toEqual([ambush]);
    expect(paying).not.toHaveBeenCalled();
  });

  it('offers a flat bonus only after the roll, never in the prompt', () => {
    rollFrom(button(), check([guided, guidance]));
    expect(held()?.named).toEqual([false]);
    nextFaces(9, 2);
    rollHeld();
    expect(logged()[0]?.meta?.offers).toEqual([guided, guidance]);
  });
});

describe('the prompt', () => {
  it('waits with nothing rolled, presets the mode and says what to do', () => {
    nextFaces();
    rollFrom(button(), check());
    expect(logged()).toHaveLength(0);
    expect(held()?.mode).toBe('normal');
    expect(held()?.rollsIn).toEqual([true]);
    expect(held()?.named).toEqual([false, false]);
    expect(spoken().at(-1)).toBe('Athletics check. Choose, then Roll.');
  });

  it('rolls the d20 at Roll, Bless in, the one-use dice offered after as written', () => {
    rollFrom(button(), check());
    nextFaces(14, 3);
    rollHeld();
    const r = logged()[0];
    expect(r?.total).toBe(14 + 3 + 3);
    expect(r?.meta?.from).toEqual([{ term: 2, source: 'Bless' }]);
    expect(r?.meta?.offers).toEqual([guidance, bardic]);
    expect(held()).toBeNull();
  });

  it('rolls an added one-use die in and spends it, offering only the rest after', () => {
    const spend = vi.fn();
    rollOffersStore.setState({ spend });
    rollFrom(button(), check());
    nameHeldDie(1);
    nextFaces(10, 2, 6);
    rollHeld();
    const r = logged()[0];
    expect(r?.total).toBe(10 + 3 + 2 + 6);
    expect(r?.meta?.from).toEqual([
      { term: 2, source: 'Bless' },
      { term: 3, source: 'Bardic Inspiration' },
    ]);
    expect(r?.meta?.offers).toEqual([guidance]);
    expect(spend).toHaveBeenCalledWith('b1', true);
  });

  it('offers none of them after under the house rule', () => {
    rollOffersStore.setState({ before: true });
    rollFrom(button(), check([guidance, failedBardic]));
    nextFaces(10, 2);
    rollHeld();
    // 2024 Bardic waits for a failure, so it is still offered after.
    expect(logged()[0]?.meta?.offers).toEqual([failedBardic]);
  });

  it('spends an added die on a natural 20 too, and offers nothing after an attack it settles', () => {
    const spend = vi.fn();
    rollOffersStore.setState({ spend });
    rollFrom(button(), swing);
    nameHeldDie(0);
    nextFaces(20, 5);
    rollHeld();
    expect(logged()[0]?.meta?.offers).toBeUndefined();
    expect(spend).toHaveBeenCalledWith('b1', true);
  });

  it('leaves Bless out when the prompt takes it out', () => {
    rollFrom(button(), check([]));
    toggleHeldRollIn(0);
    nextFaces(11);
    rollHeld();
    expect(logged()[0]?.total).toBe(14);
    expect(logged()[0]?.meta?.from).toBeUndefined();
  });

  it('rolls in the mode picked, and the cue says it was chosen', () => {
    rollFrom(button(), check([]));
    setHeldMode('adv');
    nextFaces(4, 17, 1);
    rollHeld();
    const r = logged()[0];
    expect(r?.meta?.d20?.natural).toBe(17);
    expect(r?.meta?.cue).toBe('Advantage chosen for this roll');
  });

  it('rolls when the same control is tapped again', () => {
    const from = button();
    rollFrom(from, check([]));
    nextFaces(9, 1);
    rollFrom(from, check([]));
    expect(logged()).toHaveLength(1);
    expect(held()).toBeNull();
  });

  it('lets the waiting roll go for another that waits, or one that lands', () => {
    rollFrom(button(), check([], 'Athletics check'));
    rollFrom(button(), check([], 'Stealth check'));
    expect(held()?.ask?.label).toBe('Stealth check');
    rollFrom(button(), () => roll('2d4+2', { label: 'Potion of Healing', kind: 'heal' }));
    expect(held()).toBeNull();
    expect(logged().map((r) => r.label)).toEqual(['Potion of Healing']);
  });

  it('lets it go when a roll lands from anywhere else', () => {
    rollFrom(button(), check());
    rollLogStore.getState().append(roll('1d6'));
    expect(held()).toBeNull();
  });

  it('cancels unrolled: nothing logged, nothing spent, nothing done', () => {
    const spend = vi.fn();
    const landed = vi.fn();
    rollOffersStore.setState({ spend });
    rollFrom(button(), check(), landed);
    nameHeldDie(0);
    cancelHeld();
    expect(logged()).toHaveLength(0);
    expect(spend).not.toHaveBeenCalled();
    expect(landed).not.toHaveBeenCalled();
  });
});

describe('something declared for the turn (Reckless Attack)', () => {
  /** A Greataxe attack on a barbarian's first swing, with Reckless Attack to declare. */
  const reckless =
    (declare: () => void, poisoned = false) =>
    () =>
      d20Ask('1d20+7', {
        label: 'Greataxe attack',
        riders: {
          dice: [],
          offers: [],
          advantage: [],
          disadvantage: poisoned ? ['Poisoned'] : [],
        },
        settlesOnNatural: true,
        attack: { by: 'c1', of: 'Greataxe' },
        thisTurn: [
          {
            source: 'Reckless Attack',
            mode: 'adv',
            cost: 'Attack rolls against you have advantage until your next turn',
            declare,
          },
        ],
      });

  it('waits undeclared, and declaring it moves the mode to what the sheet sets with it', () => {
    rollFrom(button(), reckless(vi.fn(), true));
    expect(held()?.declared).toEqual([false]);
    expect(held()?.mode).toBe('dis');
    declareHeld(0);
    expect(held()?.declared).toEqual([true]);
    // Poisoned's disadvantage and Reckless's advantage cancel.
    expect(held()?.mode).toBe('normal');
    declareHeld(0);
    expect(held()).toMatchObject({ declared: [false], mode: 'dis' });
  });

  it('declares it as the roll lands, before what the control does, and rolls under it', () => {
    const order: string[] = [];
    rollFrom(
      button(),
      reckless(() => order.push('declared')),
      () => order.push('landed'),
    );
    declareHeld(0);
    expect(held()?.mode).toBe('adv');
    expect(order).toEqual([]);
    nextFaces(4, 15);
    rollHeld();
    expect(order).toEqual(['declared', 'landed']);
    expect(logged()[0]).toMatchObject({
      total: 22,
      meta: { advantage: 'adv', cue: 'Advantage: Reckless Attack' },
    });
  });

  it('puts nothing in play when it is not declared, or the roll is cancelled', () => {
    const declare = vi.fn();
    rollFrom(button(), reckless(declare));
    nextFaces(12);
    rollHeld();
    rollFrom(button(), reckless(declare));
    declareHeld(0);
    cancelHeld();
    expect(declare).not.toHaveBeenCalled();
  });
});

describe('an attack in the prompt', () => {
  it('makes damage tapped while it waits after it lands, so a crit doubles it', () => {
    rollFrom(button(), swing);
    rollFrom(button(), damage, undefined, { joins: { label: 'Greataxe damage' } });
    expect(logged()).toHaveLength(0);
    expect(held()?.damage).toHaveLength(1);
    nextFaces(20, 5, 7);
    rollHeld();
    const [dmg, atk] = logged();
    expect(atk?.meta?.attack).toEqual({ by: 'c1', of: 'Greataxe', crit: true });
    expect(dmg?.meta?.critical).toBe(true);
    expect(dmg?.total).toBe(5 + 7 + 4);
    expect(dmg?.meta?.withRoll).toBe(atk?.id);
    // Damage that joined it needs no offer.
    expect(followUpStore.getState().offer).toBeNull();
  });

  it('offers its damage after a hit, doubled on a crit', () => {
    const go = vi.fn();
    rollFrom(button(), swing, undefined, { afterHit: { expr: '1d12+4', go } });
    nextFaces(20);
    rollHeld();
    expect(followUpStore.getState().offer).toMatchObject({
      id: logged()[0]?.id,
      expr: '2d12+4',
    });
  });

  it('offers no damage after a natural 1', () => {
    rollFrom(button(), swing, undefined, { afterHit: { expr: '1d12+4', go: vi.fn() } });
    nextFaces(1);
    rollHeld();
    expect(followUpStore.getState().offer).toBeNull();
  });

  it('lands damage at once while a check waits, which lets the check go', () => {
    rollFrom(button(), check());
    rollFrom(button(), damage, undefined, { joins: { label: 'Greataxe damage' } });
    expect(held()).toBeNull();
    expect(logged().map((r) => r.label)).toEqual(['Greataxe damage']);
  });

  it("lands damage that goes with no attack at once, letting the attack go (a save's, a spell cast)", () => {
    const cast = vi.fn();
    rollFrom(button(), swing);
    rollFrom(button(), () => roll('8d6', { label: 'Fireball damage', kind: 'damage' }), cast);
    expect(held()).toBeNull();
    expect(logged().map((r) => r.label)).toEqual(['Fireball damage']);
    expect(cast).toHaveBeenCalledTimes(1);
  });
});

describe('whenLanded', () => {
  it('happens at once outside a roll', () => {
    const effect = vi.fn();
    whenLanded(effect);
    expect(effect).toHaveBeenCalledTimes(1);
  });

  it('waits with a roll in the prompt: once it lands, never if it is cancelled', () => {
    const spentOnce = vi.fn();
    const making = () => {
      whenLanded(spentOnce);
      return check([])();
    };
    rollFrom(button(), making);
    expect(spentOnce).not.toHaveBeenCalled();
    cancelHeld();
    expect(spentOnce).not.toHaveBeenCalled();

    rollFrom(button(), making);
    rollHeld();
    expect(spentOnce).toHaveBeenCalledTimes(1);

    // A roll that lands at once spends it as it lands.
    rollFrom(button(), () => {
      whenLanded(spentOnce);
      return roll('1d6');
    });
    expect(spentOnce).toHaveBeenCalledTimes(2);
  });

  it('puts nothing off once a roll that threw is done', () => {
    expect(() =>
      rollFrom(button(), () => {
        throw new Error('bad dice');
      }),
    ).toThrow('bad dice');
    const effect = vi.fn();
    whenLanded(effect);
    expect(effect).toHaveBeenCalledTimes(1);
  });
});

describe('attackInPlay', () => {
  const landed = (crit: boolean) => () => {
    nextFaces(crit ? 20 : 12);
    const r = swing().roll();
    vi.restoreAllMocks();
    return r;
  };

  it('is the newest roll, past the damage rolled after it', () => {
    expect(attackInPlay()).toBeUndefined();
    rollFrom(button(), landed(true));
    expect(attackInPlay()).toEqual({ by: 'c1', of: 'Greataxe', crit: true });
    rollFrom(button(), damage);
    rollFrom(button(), damage);
    expect(attackInPlay()).toEqual({ by: 'c1', of: 'Greataxe', crit: true });
    rollFrom(button(), landed(false));
    expect(attackInPlay()).toEqual({ by: 'c1', of: 'Greataxe', crit: false });
  });

  it('lets go once a heal lands', () => {
    rollFrom(button(), landed(true));
    rollFrom(button(), () => roll('2d4+2', { label: 'Cure Wounds', kind: 'heal' }));
    expect(attackInPlay()).toBeUndefined();
  });

  it('passes plain dice rolled after it, which may add to its damage', () => {
    rollFrom(button(), landed(true));
    rollFrom(button(), () => roll('1d8', { label: 'Superiority die' }));
    expect(attackInPlay()).toEqual({ by: 'c1', of: 'Greataxe', crit: true });
  });

  it('is nothing while an attack waits, whose d20 is not rolled yet', () => {
    rollFrom(button(), landed(true));
    rollFrom(button(), swing);
    expect(attackInPlay()).toBeUndefined();
  });
});

describe('critDice', () => {
  it('doubles every die count, the modifiers once', () => {
    expect(critDice('1d12+4')).toBe('2d12+4');
    expect(critDice('2d6+1d8+3')).toBe('4d6+2d8+3');
    expect(critDice('d10')).toBe('2d10');
  });
});

describe('installHeldRoll', () => {
  it('lets the waiting roll go when a roll is logged after it is installed', () => {
    rollFrom(button(), check());
    expect(held()).not.toBeNull();
    rollLogStore.getState().append(roll('1d6'));
    expect(held()).toBeNull();
  });

  it('stops letting it go once the install is released', () => {
    uninstall();
    rollFrom(button(), check());
    rollLogStore.getState().append(roll('1d6'));
    expect(held()).not.toBeNull();
  });
});

describe("a weapon's mode in the prompt", () => {
  const offHand: TurnExtra = {
    source: 'Off-hand',
    cost: 'Takes your bonus action',
    declare: () => undefined,
    thisRoll: true,
    variant: 'context',
    excludes: ['Opportunity attack'],
    offHand: true,
  };
  const opportunity: TurnExtra = {
    source: 'Opportunity attack',
    cost: 'Uses your reaction',
    declare: () => undefined,
    thisRoll: true,
    variant: 'context',
    excludes: ['Off-hand'],
  };
  const words = (mode: WeaponMode, off: boolean) =>
    [mode === 'thrown' ? 'thrown' : mode === '2h' ? 'two-handed' : '', off ? 'off hand' : '']
      .filter((w) => w !== '')
      .join(', ');
  /** A spear's attack in `mode`: a throw has no opportunity attack, and puts off a mark. */
  const spear = (spent: string[] = []) => ({
    options: [
      { value: '1h' as const, label: '1H' },
      { value: '2h' as const, label: '2H' },
      { value: 'thrown' as const, label: 'Thrown' },
    ],
    mode: '1h' as WeaponMode,
    build: vi.fn((mode: WeaponMode, off: boolean) => {
      whenLanded(() => spent.push(`${mode}:${String(off)}`));
      const said = words(mode, off);
      return {
        ask: d20Ask('1d20+5', {
          label: `Spear${said === '' ? '' : ` (${said})`} attack`,
          riders: {
            dice: [{ dice: '1d4', source: 'Bless' }],
            offers: [bardic],
            advantage: [],
            disadvantage: [],
          },
          attack: { by: 'c1', of: 'Spear', weaponMode: mode },
          thisTurn: mode === 'thrown' ? [offHand] : [opportunity, offHand],
        }),
        afterHit: { expr: mode === '2h' ? '1d8+3' : off ? '1d6' : '1d6+3', go: vi.fn() },
      };
    }),
    picked: vi.fn(),
  });
  /** Opens the attack one-handed, built as the chip builds it: inside the roll's making. */
  const open = (weapon: ReturnType<typeof spear>) =>
    rollFrom(button(), () => weapon.build('1h', false).ask, undefined, { weapon });

  it('rebuilds the waiting attack, carrying each choice by what it is and keeping the prompt', () => {
    const weapon = spear();
    open(weapon);
    const seq = held()?.seq;
    toggleHeldRollIn(0); // Bless off
    nameHeldDie(0); // Bardic on
    declareHeld(0); // Opportunity attack
    setHeldWeaponMode('2h');
    expect(held()?.ask?.label).toBe('Spear (two-handed) attack');
    expect(held()).toMatchObject({
      seq,
      rollsIn: [false],
      named: [true],
      declared: [true, false],
      weapon: { mode: '2h' },
      afterHit: { expr: '1d8+3' },
    });
    expect(weapon.picked).toHaveBeenCalledWith('2h');
    // Thrown, the opportunity attack goes, and Off-hand keeps its place by name.
    setHeldWeaponMode('thrown');
    expect(held()?.ask?.thisTurn.map((t) => t.source)).toEqual(['Off-hand']);
    expect(held()?.declared).toEqual([false]);
  });

  it('keeps a roll mode picked by hand, and follows the sheet otherwise', () => {
    open(spear());
    setHeldMode('adv');
    setHeldWeaponMode('thrown');
    expect(held()?.mode).toBe('adv');
    setHeldMode('normal');
    setHeldWeaponMode('1h');
    expect(held()?.mode).toBe('normal');
  });

  it('lets go of what the last build put off, and lands only the build rolled', () => {
    const spent: string[] = [];
    open(spear(spent));
    setHeldWeaponMode('thrown');
    expect(spent).toEqual([]);
    nextFaces(12, 2);
    rollHeld();
    expect(spent).toEqual(['thrown:false']);
    expect(logged()[0]?.meta?.attack).toMatchObject({ of: 'Spear', weaponMode: 'thrown' });
    expect(logged()[0]?.meta?.attack?.offHand).toBeUndefined();
  });

  it('rebuilds for the off hand as Off-hand is claimed, which takes the opportunity attack back', () => {
    const weapon = spear();
    open(weapon);
    declareHeld(0); // Opportunity attack
    declareHeld(1); // Off-hand
    expect(weapon.build).toHaveBeenLastCalledWith('1h', true);
    expect(held()?.declared).toEqual([false, true]);
    expect(held()?.ask?.label).toBe('Spear (off hand) attack');
    expect(held()?.afterHit?.expr).toBe('1d6');
    // The mode changes with the claim kept.
    setHeldWeaponMode('thrown');
    expect(held()?.ask?.label).toBe('Spear (thrown, off hand) attack');
    nextFaces(12, 2);
    rollHeld();
    expect(logged()[0]?.meta?.attack).toMatchObject({ weaponMode: 'thrown', offHand: true });
  });

  it('keeps a roll mode picked by hand when Off-hand or Opportunity attack is toggled', () => {
    const weapon = spear();
    open(weapon);
    setHeldMode('adv');
    declareHeld(0); // Opportunity attack
    expect(held()?.mode).toBe('adv');
    declareHeld(1); // Off-hand (rebuilds the prompt)
    expect(held()?.mode).toBe('adv');
    declareHeld(1); // Off-hand back off
    expect(held()?.mode).toBe('adv');
  });

  it('ignores a mode the weapon does not offer, or the one it is in', () => {
    const weapon = spear();
    weapon.options = weapon.options.filter((o) => o.value !== 'thrown');
    open(weapon);
    weapon.build.mockClear();
    setHeldWeaponMode('thrown');
    setHeldWeaponMode('1h');
    expect(weapon.build).not.toHaveBeenCalled();
    expect(weapon.picked).not.toHaveBeenCalled();
  });
});

describe("a weapon's mode in the damage prompt", () => {
  /** A handaxe's damage in `mode`, Sneak Attack offered in melee alone. */
  const handaxe = (picked = vi.fn()) => {
    const build = (mode: WeaponMode, off: boolean): DamageAsk => ({
      kind: 'damage',
      label: `Handaxe damage${mode === 'thrown' ? ' (thrown)' : ''}${off ? ' (off hand)' : ''}`,
      expr: off ? '1d6' : '1d6+3',
      parts: '',
      crit: false,
      extras: [
        {
          key: 'rider:0',
          dice: '1d4',
          source: 'Frost',
          label: 'Frost',
          kind: 'rider',
          tag: 'rolls in',
        },
        ...(mode === 'thrown'
          ? []
          : [
              {
                key: 'add:sneak',
                dice: '2d6',
                source: 'Sneak Attack',
                label: 'Sneak',
                tag: 'once a turn',
                kind: 'add' as const,
              },
            ]),
        {
          key: 'add:hunt',
          dice: '1d6',
          source: 'Hunter',
          label: 'Hunter',
          kind: 'add',
          tag: 'this hit',
        },
      ],
      weapon: {
        options: [
          { value: '1h', label: 'Melee' },
          { value: 'thrown', label: 'Thrown' },
        ],
        mode,
        offHand: off,
        offHandIn: (m) => m !== '2h',
        offHandTag: 'bonus action',
        build,
        picked,
      },
    });
    return build;
  };

  it('rebuilds the damage, carrying each extra by its key', () => {
    const picked = vi.fn();
    damageFrom(null, () => handaxe(picked)('1h', false));
    toggleHeldExtra(0); // Frost off
    toggleHeldExtra(2); // Hunter on
    setHeldDamageMode('thrown');
    expect(held()?.hit?.label).toBe('Handaxe damage (thrown)');
    expect(held()?.hit?.extras.map((x) => x.key)).toEqual(['rider:0', 'add:hunt']);
    expect(held()?.hitOn).toEqual([false, true]);
    expect(picked).toHaveBeenCalledWith('thrown');
    // Back in melee, Sneak Attack starts as its kind does: off.
    setHeldDamageMode('1h');
    expect(held()?.hitOn).toEqual([false, false, true]);
  });

  it('claims the off hand and takes it back, in any mode', () => {
    damageFrom(null, () => handaxe()('thrown', false));
    toggleHeldOffHand();
    expect(held()?.hit).toMatchObject({
      label: 'Handaxe damage (thrown) (off hand)',
      expr: '1d6',
      weapon: { mode: 'thrown', offHand: true },
    });
    toggleHeldOffHand();
    expect(held()?.hit?.weapon?.offHand).toBe(false);
  });

  it('keeps the after words and the next attack of the damage it rebuilds', () => {
    const next = vi.fn();
    damageFrom(null, () => ({ ...handaxe()('1h', false), after: 'Handaxe attack: 17', next }));
    setHeldDamageMode('thrown');
    expect(held()?.hit).toMatchObject({ after: 'Handaxe attack: 17', next });
  });
});

describe("a cast's once-per-cast damage bonus", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetHeldRoll();
    rollLogStore.getState().clear();
  });
  const empowered = (on: boolean, paid: string[]) => ({
    key: 'once-cast:0',
    dice: '3',
    source: 'Empowered Evocation',
    label: 'Empowered Evocation',
    kind: 'add' as const,
    folds: true,
    noCrit: true,
    tag: on ? 'once per cast' : 'once per cast, used',
    on,
    pay: () => {
      paid.push('Empowered Evocation');
      return true;
    },
  });
  const ray = { expr: '2d6', label: 'Scorching Ray fire damage', kind: 'damage' as const };

  it('adds it once on a crit, the dice doubled and the bonus not, and pays for it', () => {
    const paid: string[] = [];
    damageFrom(null, () => spellDamageAsk(ray, true, [empowered(true, paid)]));
    expect(heldRollStore.getState().held?.hitOn).toEqual([true]);
    nextFaces(1, 2, 3, 4);
    rollHeld();
    const [dealt] = rollLogStore.getState().rolls;
    expect(dealt?.total).toBe(1 + 2 + 3 + 4 + 3);
    expect(paid).toEqual(['Empowered Evocation']);
  });

  it('starts off once used, so a later hit leaves it out', () => {
    const paid: string[] = [];
    damageFrom(null, () => spellDamageAsk(ray, false, [empowered(false, paid)]));
    expect(heldRollStore.getState().held?.hitOn).toEqual([false]);
    nextFaces(5, 6);
    rollHeld();
    expect(rollLogStore.getState().rolls[0]?.total).toBe(11);
    expect(paid).toEqual([]);
  });
});
