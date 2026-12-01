// @vitest-environment jsdom
// REL-007 (#98): the sheet's one edit of its own, current HP following the
// maximum while a character is being built, must reach the session marked as
// automatic. Unmarked, it raises save conflicts the person never caused, and
// two tabs deriving different maxima would trade writes for as long as both
// stayed open.
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, newCharacterDoc, type PlayState } from '@/engine/types';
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
