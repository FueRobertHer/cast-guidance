// @vitest-environment jsdom
// REL-007 (#98): the sheet's one edit of its own, current HP following the
// maximum while a character is being built, must reach the session marked as
// automatic. Unmarked, it raises save conflicts the person never caused, and
// two tabs deriving different maxima would trade writes for as long as both
// stayed open.
import { renderHook } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import {
  type CharacterDoc,
  type EngineContext,
  newCharacterDoc,
  type PlayState,
} from '@/engine/types';
import { benchCharacters, benchReleaseFiles } from '../../../tests-fixtures/benchCharacters';
import { makeTestContext } from '../../../tests-fixtures/testWorld';
import { PLAY_NOT_DERIVED, useCharacterSheet } from './useCharacterSheet';

const session = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  update: vi.fn(),
  /** The app's table rules, by identity: a new object is a rule changed in Settings. */
  appRules: {} as Record<string, unknown>,
  /** The game data, by identity: a new object is data landed or refreshed. */
  registry: undefined as unknown,
}));

vi.mock('@/stores/tableRules', () => ({ useAppTableRules: () => session.appRules }));

vi.mock('@/engine/derive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/derive')>();
  return { ...actual, deriveSheet: vi.fn(actual.deriveSheet) };
});
vi.mock('@/data5e/hooks', () => ({
  useRegistryState: () => ({
    registry: (session.registry ??= makeTestContext()),
    status: 'ready',
    error: null,
    retry: () => undefined,
  }),
}));
vi.mock('@/data5e/engineAdapter', () => ({
  engineContextFor: (r: unknown) => r,
  entityLookup: (r: unknown) => r,
}));
vi.mock('@/stores/characterSession', () => ({
  characterSessionStore: {
    getState: () => ({
      ...session.state,
      load: async () => true,
      flush: async () => undefined,
      update: session.update,
      restore: () => undefined,
    }),
  },
  useCharacterSession: <T,>(select: (state: Record<string, unknown>) => T): T =>
    select(session.state),
}));

const derived = vi.mocked(deriveSheet);

function warrior(): CharacterDoc {
  const doc = newCharacterDoc('c1', 'Hero', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] }];
  return doc;
}

const SHIELD_OF_FAITH = {
  id: 'fx',
  name: 'Shield of Faith',
  parts: [{ kind: 'acBonus' as const, amount: 2 }],
};

/**
 * A warrior with help in play, and build effects that hold only while a play
 * state does, so the build alone reads hit points, conditions and
 * concentration.
 */
function helped(): CharacterDoc {
  const doc = warrior();
  // A character in play: its hit points are its own, not the maximum.
  doc.play.hpInitialized = true;
  doc.play.currentHp = 20;
  doc.play.activeEffects = [SHIELD_OF_FAITH];
  const origin = { label: 'Grit', uid: 'custom|grit', type: 'custom' } as const;
  doc.customEffects = [
    { origin, kind: 'acBonus', amount: 1, while: [{ state: 'bloodied' }] },
    { origin, kind: 'initiativeBonus', amount: 3, while: [{ state: 'concentrating' }] },
    { origin, kind: 'acBonus', amount: 5, while: [{ state: 'condition', condition: 'Prone' }] },
  ];
  return doc;
}

function show(doc: CharacterDoc, rev: number) {
  session.state = {
    doc,
    rev,
    requestedId: 'c1',
    loadStatus: 'ready',
    loadError: null,
    saveStatus: 'saved',
    saveCharacterId: 'c1',
  };
}

beforeEach(() => {
  session.update.mockClear();
  derived.mockClear();
});

describe('useCharacterSheet', () => {
  it('has current HP follow the maximum as an automatic edit', () => {
    const doc = warrior();
    doc.play.hpInitialized = false;
    doc.play.currentHp = 1;
    show(doc, 1);

    renderHook(() => useCharacterSheet('c1'));

    expect(session.update).toHaveBeenCalledTimes(1);
    const [recipe, label, opts] = session.update.mock.calls[0] ?? [];
    expect(label).toBeUndefined();
    expect(opts).toEqual({ automatic: true });
    const followed = structuredClone(doc);
    (recipe as (d: CharacterDoc) => void)(followed);
    expect(followed.play.currentHp).toBe(deriveSheet(doc, makeTestContext()).maxHp.value);
  });

  it('derives once, not twice, for a play change the build alone does not read', () => {
    let doc = helped();
    show(doc, 1);
    const { result, rerender } = renderHook(() => useCharacterSheet('c1'));
    const before = result.current.built;
    expect(before).toBeTruthy();
    expect(before).not.toBe(result.current.sheet);
    derived.mockClear();

    doc = structuredClone(doc);
    doc.play.slotsSpent = [1];
    doc.play.resources = [{ key: 'grit', used: 1 }];
    doc.play.activeEffects = [
      SHIELD_OF_FAITH,
      { id: 'fx2', name: 'Haste', parts: [{ kind: 'acBonus', amount: 2 }] },
    ];
    show(doc, 2);
    rerender();

    expect(derived).toHaveBeenCalledTimes(1);
    expect(result.current.built).toBe(before);
    expect(result.current.sheet?.ac.value).toBe((before?.ac.value ?? 0) + 4);
  });

  const remakes: Array<[string, () => void]> = [
    ['a table rule changes', () => void (session.appRules = {})],
    ['the game data changes', () => void (session.registry = makeTestContext())],
  ];
  for (const [when, remake] of remakes) {
    it(`derives the build alone again when ${when}`, () => {
      const doc = helped();
      show(doc, 1);
      const { result, rerender } = renderHook(() => useCharacterSheet('c1'));
      const before = result.current.built;
      derived.mockClear();

      remake();
      show(structuredClone(doc), 2);
      rerender();

      expect(derived).toHaveBeenCalledTimes(2);
      expect(result.current.built).not.toBe(before);
    });
  }

  // Each change made alone, then the hook's two sheets against fresh derives.
  const changes: Array<[string, (p: PlayState) => void]> = [
    ['hit points (bloodied)', (p) => void (p.currentHp = 5)],
    ['hit points (not set yet)', (p) => void (p.hpInitialized = false)],
    ['a condition', (p) => void (p.conditions = [{ id: 'Prone' }])],
    ['an ignored condition', (p) => void (p.conditions = [{ id: 'Prone', ignored: true }])],
    ['concentration', (p) => void (p.concentratingOn = { label: 'Bless' })],
    ['effects in play (none left)', (p) => void delete p.activeEffects],
    ['an effect switched off', (p) => void (p.activeEffects = [{ ...SHIELD_OF_FAITH, off: true }])],
    ['temporary hit points', (p) => void (p.tempHp = 7)],
    ['slots', (p) => void (p.slotsSpent = [2])],
    ['resources', (p) => void (p.resources = [{ key: 'x', used: 1 }])],
    ['the turn', (p) => void (p.turn = { action: true, bonus: false, reaction: false })],
    ['death saves', (p) => void (p.deathSaves = { success: 1, fail: 2 })],
  ];
  for (const [what, change] of changes) {
    it(`keeps both sheets fresh after a change to ${what}`, () => {
      const doc = helped();
      show(doc, 1);
      const { result, rerender } = renderHook(() => useCharacterSheet('c1'));
      const next = structuredClone(doc);
      change(next.play);
      show(next, 2);
      rerender();

      const ctx = makeTestContext();
      expect(result.current.sheet).toEqual(deriveSheet(next, ctx));
      const inPlay = (next.play.activeEffects ?? []).length > 0;
      if (inPlay) {
        expect(result.current.built).toEqual(deriveSheet(next, ctx, { active: false }));
      } else {
        expect(result.current.built).toBe(result.current.sheet);
      }
    });
  }

  it('reads none of the play fields it leaves out of the build key', () => {
    // A tripwire: once a derive reads one of these, a kept build would go
    // stale, so the field must come off PLAY_NOT_DERIVED.
    const doc = helped();
    doc.play.concentratingOn = { label: 'Bless' };
    doc.play.conditions = [{ id: 'Prone' }];
    const read = new Set<string>();
    const watched: CharacterDoc = {
      ...doc,
      play: new Proxy(doc.play, {
        get(target, key, receiver) {
          if (typeof key === 'string') read.add(key);
          return Reflect.get(target, key, receiver);
        },
      }),
    };
    const ctx = makeTestContext();
    deriveSheet(watched, ctx);
    deriveSheet(watched, ctx, { active: false });

    expect(read.size).toBeGreaterThan(2);
    const skipped: readonly string[] = PLAY_NOT_DERIVED;
    expect([...read].filter((k) => skipped.includes(k))).toEqual([]);
  });
});

/** One tap or edit, made on top of the one before. */
interface Tap {
  what: string;
  /**
   * Whether it changes only what no derive reads (the play fields in
   * `PLAY_NOT_DERIVED`, the edit time, the portrait), so the sheets stay the
   * same objects and nothing is derived.
   */
  counter: boolean;
  change: (doc: CharacterDoc) => void;
}

const spendSlot = (d: CharacterDoc) => {
  const [first = 0, ...rest] = d.play.slotsSpent;
  d.play.slotsSpent = [first + 1, ...rest];
};

/** What a session at the table does, in order: counters first, then what the sheet reads. */
const TAPS: Tap[] = [
  { what: 'spend a slot', counter: true, change: spendSlot },
  {
    what: 'spend a pip',
    counter: true,
    change: (d) => void d.play.resources.push({ key: 'tap-pool', used: 1 }),
  },
  {
    what: 'gain temporary hit points',
    counter: true,
    change: (d) => {
      d.play.tempHp = 6;
      d.play.tempHpFrom = 'Heroism';
    },
  },
  {
    what: 'spend a hit die',
    counter: true,
    change: (d) => void (d.play.hitDiceSpent = { ...d.play.hitDiceSpent, d8: 1 }),
  },
  {
    what: 'mark a death save',
    counter: true,
    change: (d) => void (d.play.deathSaves = { success: 1, fail: 0 }),
  },
  { what: 'take inspiration', counter: true, change: (d) => void (d.play.inspiration = true) },
  { what: 'count coins', counter: true, change: (d) => void (d.play.currency.gp += 15) },
  {
    what: 'mark the turn',
    counter: true,
    change: (d) => void (d.play.turn = { action: true, bonus: false, reaction: false }),
  },
  {
    what: 'save (the edit time moves)',
    counter: true,
    change: (d) => void (d.updatedAt = '2026-12-11T10:00:00.000Z'),
  },
  {
    what: 'set a portrait',
    counter: true,
    change: (d) => void (d.avatar = 'data:image/png;base64,AAAA'),
  },
  {
    what: 'start an effect',
    counter: false,
    change: (d) =>
      void (d.play.activeEffects = [
        ...(d.play.activeEffects ?? []),
        { id: 'tap-haste', name: 'Haste', parts: [{ kind: 'acBonus', amount: 2 }] },
      ]),
  },
  {
    what: 'add a condition',
    counter: false,
    change: (d) => void (d.play.conditions = [...d.play.conditions, { id: 'Prone' }]),
  },
  { what: 'take damage', counter: false, change: (d) => void (d.play.currentHp -= 3) },
  {
    what: 'change a build field',
    counter: false,
    change: (d) => void (d.abilities.base.str += 2),
  },
  { what: 'spend a slot after all that', counter: true, change: spendSlot },
];

/**
 * Plays `TAPS` on `start` through the hook, with `ctx` as the game data, and
 * holds what it gives at every step against fresh derives of that doc.
 */
function playTaps(start: CharacterDoc, ctx: EngineContext) {
  session.registry = ctx;
  let doc: CharacterDoc = { ...structuredClone(start), id: 'c1' };
  let rev = 1;
  show(doc, rev);
  const { result, rerender } = renderHook(() => useCharacterSheet('c1'));
  expect(result.current.sheet).toEqual(deriveSheet(doc, ctx));
  for (const tap of TAPS) {
    const before = result.current;
    doc = structuredClone(doc);
    tap.change(doc);
    rev += 1;
    show(doc, rev);
    derived.mockClear();
    rerender();
    const derives = derived.mock.calls.length;
    const { sheet, built } = result.current;

    expect(sheet, tap.what).toEqual(deriveSheet(doc, ctx));
    const inPlay = (doc.play.activeEffects ?? []).length > 0;
    if (inPlay) expect(built, tap.what).toEqual(deriveSheet(doc, ctx, { active: false }));
    else expect(built, tap.what).toBe(sheet);
    if (tap.counter) {
      expect(sheet, tap.what).toBe(before.sheet);
      expect(built, tap.what).toBe(before.built);
      expect(derives, tap.what).toBe(0);
    } else {
      expect(sheet, tap.what).not.toBe(before.sheet);
      expect(derives, tap.what).toBeGreaterThan(0);
    }
  }
}

/** The doc fields and play fields one derive and one of the build alone read. */
function fieldsRead(doc: CharacterDoc, ctx: EngineContext): { doc: string[]; play: string[] } {
  const read = { doc: new Set<string>(), play: new Set<string>() };
  const watch = <T extends object>(target: T, into: Set<string>): T =>
    new Proxy(target, {
      get(t, key, receiver) {
        if (typeof key === 'string') into.add(key);
        return Reflect.get(t, key, receiver);
      },
    });
  const watched = watch({ ...doc, play: watch(doc.play, read.play) }, read.doc);
  deriveSheet(watched, ctx);
  deriveSheet(watched, ctx, { active: false });
  return { doc: [...read.doc], play: [...read.play] };
}

describe('useCharacterSheet: a tap that changes only counters', () => {
  afterEach(() => {
    // The next test makes its own test-world registry again.
    session.registry = undefined;
  });

  it('reuses the sheets it derived, and derives what the sheet reads', () => {
    playTaps(helped(), makeTestContext());
  });

  it('reads neither the edit time nor the portrait', () => {
    const doc = helped();
    doc.avatar = 'data:image/png;base64,AAAA';
    const read = fieldsRead(doc, makeTestContext());
    expect(read.doc).toContain('play');
    expect(read.doc.filter((k) => k === 'updatedAt' || k === 'avatar')).toEqual([]);
  });
});

describe('useCharacterSheet: a character built outside the free rules', () => {
  afterEach(() => {
    session.registry = undefined;
  });

  /** The test world, with the warrior's class on the free rules' shelf. */
  const freeRules = (): EngineContext => {
    const world = makeTestContext();
    return {
      ...world,
      get: (type, name, source) =>
        type === 'class' && name === 'Warrior' ? undefined : world.get(type, name, source),
      isShelved: (type, name) => type === 'class' && name === 'Warrior',
    };
  };

  it('is locked: it derives nothing and saves nothing, not even the HP that follows the maximum', () => {
    const doc = warrior();
    doc.play.hpInitialized = false;
    doc.play.currentHp = 1;
    session.registry = freeRules();
    show(doc, 1);

    const { result } = renderHook(() => useCharacterSheet('c1'));

    expect(result.current.locked).toEqual(['Warrior']);
    expect(result.current.sheet).toBeNull();
    expect(derived).not.toHaveBeenCalled();
    expect(session.update).not.toHaveBeenCalled();
  });

  it('opens as before once the class is shown', () => {
    const doc = warrior();
    doc.play.hpInitialized = true;
    session.registry = makeTestContext();
    show(doc, 1);

    const { result } = renderHook(() => useCharacterSheet('c1'));

    expect(result.current.locked).toEqual([]);
    expect(result.current.sheet).not.toBeNull();
  });
});

// The pinned game data is never in the repo: set BENCH_RELEASE as
// `bun run bench` does, or this skips.
const release = benchReleaseFiles();
describe.skipIf(release === undefined)('useCharacterSheet on the bench characters', () => {
  let bench: { context: EngineContext; caster: CharacterDoc; martial: CharacterDoc };
  beforeAll(async () => {
    const [{ normalizeDataset }, { withBuiltInRules }, { DATA_TAG }, adapter] = await Promise.all([
      import('@/data5e/normalize'),
      import('@/data5e/builtInRules'),
      import('@/data5e/config'),
      vi.importActual<typeof import('@/data5e/engineAdapter')>('@/data5e/engineAdapter'),
    ]);
    const registry = await withBuiltInRules(normalizeDataset(release as Map<string, unknown>));
    const context = adapter.engineContextFor(registry, {});
    bench = { context, ...benchCharacters(registry, context, DATA_TAG) };
  }, 120_000);
  afterEach(() => {
    session.registry = undefined;
  });

  for (const who of ['caster', 'martial'] as const) {
    it(`reuses the ${who}'s sheets for counters, and derives what the sheet reads`, () => {
      playTaps(bench[who], bench.context);
    });

    it(`reads none of the fields left out of the derive key for the ${who}`, () => {
      const doc = structuredClone(bench[who]);
      doc.avatar = 'data:image/png;base64,AAAA';
      const read = fieldsRead(doc, bench.context);
      expect(read.play.length).toBeGreaterThan(2);
      const skipped: readonly string[] = PLAY_NOT_DERIVED;
      expect(read.play.filter((k) => skipped.includes(k))).toEqual([]);
      expect(read.doc.filter((k) => k === 'updatedAt' || k === 'avatar')).toEqual([]);
    });
  }
});
