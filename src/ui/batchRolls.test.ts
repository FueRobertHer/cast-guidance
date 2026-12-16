// @vitest-environment jsdom
// Attacks rolled all at once (`RollBatch`): the store rolls each attack's own
// d20 and pays once, and the hits' damage rolls hit by hit, each extra on the
// hits it rides on (every hit, the first, or once a turn on a crit).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTableCrit } from '@/dice/roll';
import type { DiceRollDetail, RollResult } from '@/dice/types';
import { setMultiAttackBatch } from '@/lib/multiAttackPref';
import { quickRollFrom, setQuickRoll } from '@/lib/quickRoll';
import {
  type AllMissRule,
  type BatchHit,
  batchClaimed,
  batchSize,
  type DamageAsk,
  type DamageExtra,
  damageFrom,
  declareHeld,
  foretellHeld,
  heldRollStore,
  installHeldRoll,
  type RollBatch,
  resetHeldRoll,
  rollFrom,
  rollHeld,
  spellDamageAsk,
  weaponRoll,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { rollOffersStore } from '@/stores/rollOffers';
import { perOf, rollBatchDamage, setHeldBatch, stepHeldBatch } from './batchRolls';
import { d20Ask, type TurnExtra } from './d20Tests';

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

const opportunity: TurnExtra = {
  source: 'Opportunity attack',
  cost: 'Uses your reaction',
  declare: () => undefined,
  thisRoll: true,
  variant: 'context',
};

/** A Scorching Ray of three rays, Bless rolling in, crit on 19 or 20 when asked. */
const ray = (critFrom = 20, thisTurn: TurnExtra[] = []) =>
  d20Ask('1d20+5', {
    label: 'Scorching Ray spell attack',
    riders: {
      dice: [{ dice: '1d4', source: 'Bless' }],
      offers: [],
      advantage: [],
      disadvantage: [],
    },
    settlesOnNatural: true,
    attack: { by: 'c1', of: 'Scorching Ray', critFrom },
    thisTurn,
  });

const held = () => heldRollStore.getState().held;
/** The roll waiting, there or the test fails. */
const waiting = () => {
  const h = held();
  if (h === null) throw new Error('nothing waits');
  return h;
};
const logged = () => rollLogStore.getState().rolls;
const dice = (r: RollResult | undefined) =>
  (r?.terms ?? []).filter((t): t is DiceRollDetail => t.kind === 'dice').map((t) => t.rolls.length);

let release: () => void = () => undefined;
beforeEach(() => {
  release = installHeldRoll();
});
afterEach(() => {
  release();
  vi.restoreAllMocks();
  resetHeldRoll();
  rollLogStore.getState().clear();
  setMultiAttackBatch(false);
  setQuickRoll(false);
  rollOffersStore.setState({ pay: null });
  setTableCrit('doubleDice');
});

describe('the roll prompt with a batch', () => {
  it('starts off unless the setting says, and switches for one roll', () => {
    const onBatchLanded = vi.fn();
    rollFrom(null, () => ray(), undefined, { batch: { max: () => 3, unit: 'ray', onBatchLanded } });
    expect(held()?.batchOn).toBe(false);
    expect(batchSize(waiting())).toBe(1);
    setHeldBatch(true);
    expect(batchSize(waiting())).toBe(3);
  });

  it('is taken out by an opportunity attack or a foretold d20, and comes back without them', () => {
    setMultiAttackBatch(true);
    const portent = () => ({
      ...ray(20, [opportunity]),
      foretold: [{ source: 'Portent', v: 15 }],
    });
    rollFrom(null, portent as never, undefined, { batch: { max: () => 3, unit: 'ray' } });
    expect(batchSize(waiting())).toBe(3);
    declareHeld(0);
    expect(batchSize(waiting())).toBe(1);
    declareHeld(0);
    expect(batchSize(waiting())).toBe(3);
    foretellHeld(0);
    expect(batchSize(waiting())).toBe(1);
  });

  it('never batches when blocked', () => {
    setMultiAttackBatch(true);
    rollFrom(null, () => ray(), undefined, {
      batch: { max: () => 3, unit: 'dart', blockedReason: 'One by one.' },
    });
    expect(batchSize(waiting())).toBe(1);
  });

  it('steps an up-to count between 1 and its most', () => {
    setMultiAttackBatch(true);
    rollFrom(null, () => ray(), undefined, { batch: { max: () => 5, unit: 'target', upTo: true } });
    expect(batchSize(waiting())).toBe(5);
    stepHeldBatch(1);
    expect(batchSize(waiting())).toBe(5);
    for (let i = 0; i < 6; i++) stepHeldBatch(-1);
    expect(batchSize(waiting())).toBe(1);
    stepHeldBatch(1);
    expect(batchSize(waiting())).toBe(2);
  });

  it('rolls each attack its own d20 and Bless, lands them in one change, and pays once', () => {
    setMultiAttackBatch(true);
    const onLanded = vi.fn();
    const onBatchLanded = vi.fn();
    const cast = vi.fn();
    const seq = rollLogStore.getState().seq;
    rollFrom(null, () => ray(), onLanded, {
      batch: { max: () => 3, unit: 'ray', onBatchLanded },
    });
    // Each ray: its d20, then Bless's d4. Ray 2 is a natural 20.
    nextFaces(4, 1, 20, 2, 9, 3);
    heldRollStore.setState((s) => ({
      held: s.held === null ? null : { ...s.held, cast: { cast, dice: () => undefined } as never },
    }));
    rollHeld();
    expect(rollLogStore.getState().seq).toBe(seq + 1);
    expect(logged()).toHaveLength(3);
    // The crit is the newest, so damage tapped after goes with it.
    expect(logged()[0]?.meta?.attack?.crit).toBe(true);
    expect(onLanded).not.toHaveBeenCalled();
    expect(onBatchLanded).toHaveBeenCalledTimes(1);
    expect(onBatchLanded.mock.calls[0]?.[0]).toBe(3);
    expect(cast).toHaveBeenCalledTimes(1);
    const batch = heldRollStore.getState().batch;
    expect(batch?.kind).toBe('hits');
    // Shown in the order rolled.
    expect(batch?.kind === 'hits' && batch.rolls.map((r) => r.total)).toEqual([10, 27, 17]);
  });

  it('lets a roll after the batch through (the toast lets the batch go)', () => {
    setMultiAttackBatch(true);
    rollFrom(null, () => ray(), undefined, { batch: { max: () => 2, unit: 'ray' } });
    nextFaces(4, 1, 5, 1);
    rollHeld();
    expect(heldRollStore.getState().batch?.logSeq).toBe(rollLogStore.getState().seq);
  });
});

const hit = (n: number, crit: boolean): BatchHit => ({
  n,
  crit,
  roll: { expr: '1d20+5', total: 20, terms: [], at: 0, id: `a${String(n)}` },
});

const extra = (over: Partial<DamageExtra>): DamageExtra => ({
  key: over.source ?? 'x',
  dice: '1d6',
  source: 'X',
  label: 'X damage',
  kind: 'rider',
  tag: 'rolls in',
  ...over,
});

const ask = (extras: DamageExtra[]): DamageAsk => ({
  kind: 'damage',
  label: 'Longsword slashing damage',
  expr: '1d8+3',
  damageType: 'slashing',
  parts: '',
  crit: false,
  extras,
});

/** Each hit's rolls, by label: the dice groups each rolled. */
const shape = (groups: ReturnType<typeof rollBatchDamage>) =>
  groups.map((g) => g.rolls.map((r) => `${r.label ?? ''} ${String(dice(r))}`));

describe('a batch’s damage, hit by hit', () => {
  it('reads what each extra rides on: a paid one once, a rider on every hit', () => {
    expect(perOf(extra({}))).toBe('hit');
    expect(perOf(extra({ pay: () => true }))).toBe('turn');
    expect(perOf(extra({ best: true }))).toBe('turn');
    expect(perOf(extra({ per: 'first', pay: () => true }))).toBe('first');
  });

  it('rolls a rider (Flame Tongue) on every hit, twice on a crit', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 0;
      return buf;
    });
    const flame = extra({ source: 'Flame Tongue', label: 'Longsword fire damage', dice: '2d6' });
    const groups = rollBatchDamage(
      ask([flame]),
      [true],
      [hit(1, false), hit(2, true)],
      undefined,
      null,
    );
    expect(shape(groups)).toEqual([
      ['Longsword slashing damage 1', 'Longsword fire damage 2'],
      ['Longsword slashing damage 2', 'Longsword fire damage 4'],
    ]);
    // Each goes with its own attack.
    expect(groups[1]?.rolls[0]?.meta?.withRoll).toBe('a2');
  });

  it('adds a once-per-cast bonus (Empowered Evocation) once, never doubled', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 0;
      return buf;
    });
    const pay = vi.fn(() => true);
    const evocation = extra({
      source: 'Empowered Evocation',
      dice: '3',
      kind: 'add',
      folds: true,
      noCrit: true,
      per: 'first',
      pay,
    });
    const groups = rollBatchDamage(
      ask([evocation]),
      [true],
      [hit(1, true), hit(2, false)],
      undefined,
      null,
    );
    // Ray 1 crit: 2d8 at 1 each, +3 STR, +3 once (not 6).
    expect(groups[0]?.rolls[0]?.total).toBe(1 + 1 + 3 + 3);
    expect(groups[1]?.rolls[0]?.total).toBe(1 + 3);
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('puts a next-hit coating on the first hit, as its crit says, not a later one’s', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 0;
      return buf;
    });
    const poison = extra({
      source: 'Basic Poison',
      label: 'Basic Poison poison damage',
      dice: '1d4',
      kind: 'own',
      per: 'first',
      pay: () => true,
    });
    const groups = rollBatchDamage(
      ask([poison]),
      [true],
      [hit(1, false), hit(2, true)],
      undefined,
      null,
    );
    expect(shape(groups)).toEqual([
      ['Longsword slashing damage 1', 'Basic Poison poison damage 1'],
      ['Longsword slashing damage 2'],
    ]);
  });

  it('adds a once-a-turn die (Sneak Attack) once, on the crit, doubled', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 0;
      return buf;
    });
    const pay = vi.fn(() => true);
    const sneak = extra({
      source: 'Sneak Attack',
      label: 'Sneak Attack',
      dice: '3d6',
      kind: 'add',
      folds: true,
      pay,
    });
    const groups = rollBatchDamage(
      ask([sneak]),
      [true],
      [hit(1, false), hit(2, true)],
      undefined,
      null,
    );
    expect(groups.map((g) => dice(g.rolls[0]))).toEqual([[1], [2, 6]]);
    expect(pay).toHaveBeenCalledTimes(1);
    // With no crit, it goes on the first hit.
    const plain = rollBatchDamage(
      ask([sneak]),
      [true],
      [hit(1, false), hit(2, false)],
      undefined,
      null,
    );
    expect(plain.map((g) => dice(g.rolls[0]))).toEqual([[1, 3], [1]]);
  });

  it('rolls one hit’s weapon dice twice for Savage Attacker, not every hit’s', () => {
    nextFaces(2, 7, 5);
    const pay = vi.fn(() => true);
    const savage = extra({ source: 'Savage Attacker', dice: '', kind: 'add', best: true, pay });
    const groups = rollBatchDamage(
      ask([savage]),
      [true],
      [hit(1, false), hit(2, false)],
      undefined,
      null,
    );
    expect(groups[0]?.rolls[0]?.meta?.cue).toBe('Savage Attacker: rolled 5 and 10, kept 10');
    expect(groups[1]?.rolls[0]?.meta?.cue).toBeUndefined();
    expect(groups[1]?.rolls[0]?.total).toBe(8);
    expect(pay).toHaveBeenCalledTimes(1);
  });

  it('follows the table’s crit rule hit by hit (maximum plus a roll, double the total)', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 0;
      return buf;
    });
    setTableCrit('maxPlusRoll');
    let groups = rollBatchDamage(ask([]), [], [hit(1, true), hit(2, false)], undefined, null);
    expect(groups.map((g) => g.rolls[0]?.total)).toEqual([8 + 1 + 3, 1 + 3]);
    setTableCrit('doubleTotal');
    groups = rollBatchDamage(ask([]), [], [hit(1, true), hit(2, false)], undefined, null);
    expect(groups.map((g) => g.rolls[0]?.total)).toEqual([(1 + 3) * 2, 1 + 3]);
  });
});

/** Jim's Magic Missile's three darts: every dart rolls first, a 1 on any missing them all. */
const darts = (rule: Partial<AllMissRule> = {}, over: Partial<RollBatch> = {}): RollBatch => ({
  max: () => 3,
  unit: 'dart',
  requireBatch: true,
  allMissOnOne: {
    reason: 'All darts roll first: a 1 on any dart makes every dart miss.',
    selfDamagePerAttack: 1,
    damageType: 'force',
    ...rule,
  },
  ...over,
});

describe("a volley that rolls first (Jim's Magic Missile)", () => {
  it('starts on with the setting off, and the switch never turns it off', () => {
    rollFrom(null, () => ray(), undefined, { batch: darts() });
    expect(held()?.batchOn).toBe(true);
    setHeldBatch(false);
    expect(held()?.batchOn).toBe(true);
    expect(batchSize(waiting())).toBe(3);
  });

  it('keeps every dart with a foretold d20, which goes on the first', () => {
    rollOffersStore.setState({ pay: () => true });
    const portent = () =>
      d20Ask('1d20+5', {
        label: "Jim's Magic Missile spell attack",
        riders: {
          dice: [],
          offers: [],
          advantage: [],
          disadvantage: [],
          foretold: [{ source: 'Portent', v: 15, pay: { kind: 'free' } as never }],
        },
        settlesOnNatural: true,
        attack: { by: 'c1', of: "Jim's Magic Missile", critFrom: 20 },
      });
    rollFrom(null, portent, undefined, { batch: darts() });
    foretellHeld(0);
    expect(batchClaimed(waiting())).toBe(true);
    expect(batchSize(waiting())).toBe(3);
    // Portent's 15 is dart 1's d20; darts 2 and 3 roll theirs.
    nextFaces(9, 11);
    rollHeld();
    const batch = heldRollStore.getState().batch;
    const rolled = batch?.kind === 'hits' ? batch.rolls : [];
    expect(rolled).toHaveLength(3);
    expect(rolled[0]?.meta?.d20?.natural).toBe(15);
    expect(rolled[0]?.meta?.foretold).toBeDefined();
    expect(rolled[1]?.meta?.foretold).toBeUndefined();
  });

  it('lets no damage wait on it: the hits picked bring their damage', () => {
    rollFrom(null, () => ray(), undefined, { batch: darts() });
    damageFrom(null, () => spellDamageAsk({ expr: '2d4', label: 'Force', kind: 'damage' }, false));
    expect(waiting().queued).toBeUndefined();
    rollFrom(null, () => ({ expr: '2d4', total: 5, terms: [], at: 0 }), undefined, {
      joins: { label: 'Force damage' },
    });
    expect(waiting().damage).toHaveLength(0);
  });

  it('says what a misfire costs for the count rolled, through the caster’s defenses', () => {
    const apply = vi.fn();
    const hurt = vi.fn((amount: number) => ({
      taken: Math.floor(amount / 2),
      why: `${String(amount)} force: halved`,
      apply,
    }));
    rollFrom(null, () => ray(), undefined, { batch: darts({ hurt }) });
    nextFaces(1, 1, 9, 1, 9, 1);
    rollHeld();
    const batch = heldRollStore.getState().batch;
    expect(hurt).toHaveBeenCalledWith(3);
    expect(batch?.allMissOnOne).toMatchObject({
      unit: 'dart',
      count: 3,
      selfDamage: 3,
      taken: 1,
      damageType: 'force',
      why: '3 force: halved',
    });
    expect(batch?.allMissOnOne?.applySelfDamage).toBe(apply);
  });

  it('offers nothing to take when the defenses stop all of it', () => {
    const hurt = () => ({ taken: 0, why: '3 force: stops all of it', apply: vi.fn() });
    rollFrom(null, () => ray(), undefined, { batch: darts({ hurt }) });
    nextFaces(1, 1, 9, 1, 9, 1);
    rollHeld();
    const view = heldRollStore.getState().batch?.allMissOnOne;
    expect(view?.taken).toBe(0);
    expect(view?.applySelfDamage).toBeUndefined();
  });

  it('rolls every dart at a Quick Roll tap, the setting off', () => {
    setQuickRoll(true);
    nextFaces(10, 1, 11, 1, 12, 1);
    quickRollFrom(null, () => ray(), undefined, { batch: darts() });
    const batch = heldRollStore.getState().batch;
    expect(held()).toBeNull();
    expect(batch?.kind === 'hits' && batch.rolls).toHaveLength(3);
  });

  it('asks how many first under Quick Roll when the count is up to', () => {
    setQuickRoll(true);
    nextFaces();
    quickRollFrom(null, () => ray(), undefined, { batch: darts({}, { upTo: true }) });
    expect(held()?.batchOn).toBe(true);
    expect(heldRollStore.getState().batch).toBeNull();
  });
});

describe('a critical hit with dice of its own (critExpr)', () => {
  const missile = (crit: boolean): DamageAsk => ({
    ...spellDamageAsk(
      { expr: '2d4', label: 'Force damage', kind: 'damage', critExpr: '5d4' },
      crit,
    ),
  });

  it('rolls 5d4 once on a crit, never 4d4 or 10d4, and marks it replaced', () => {
    nextFaces(1, 2, 3, 4, 1);
    const r = weaponRoll(missile(true));
    expect(r.expr).toBe('5d4');
    expect(dice(r)).toEqual([5]);
    expect(r.total).toBe(11);
    expect(r.meta).toMatchObject({ critical: true, critReplaced: true });
  });

  it('rolls the crit hit’s 5d4 and the other hit’s 2d4 in a batch', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 0;
      return buf;
    });
    const groups = rollBatchDamage(
      missile(false),
      [],
      [hit(1, true), hit(2, false)],
      undefined,
      null,
    );
    expect(groups.map((g) => g.rolls.map((r) => r.expr))).toEqual([['5d4'], ['2d4']]);
    expect(groups[0]?.rolls[0]?.meta?.critReplaced).toBe(true);
    expect(groups[1]?.rolls[0]?.meta?.critical).toBeUndefined();
  });

  it('rolls under the table’s rule all the same: its own dice once', () => {
    setTableCrit('maxPlusRoll');
    nextFaces(1, 1, 1, 1, 1);
    const r = weaponRoll(missile(true));
    expect(r.total).toBe(5);
    expect(r.meta?.critRule).toBeUndefined();
  });
});
