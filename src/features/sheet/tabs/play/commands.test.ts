import { describe, expect, it } from 'vitest';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import {
  applyDeathSave,
  setForetold,
  setOverride,
  startNewTurn,
  tapDeathSavePip,
  toggleExtraUse,
  toggleInspiration,
  toggleTurnSlot,
} from './commands';

const HP = { maxHp: 10, edition: '2024' as const };
const turnOf = (d: CharacterDoc) => d.play.turn;
const doc = () => newCharacterDoc('c1', 'Lyra', 'test');

describe('setOverride', () => {
  it('sets a value and clears it with null', () => {
    const d = doc();
    setOverride(d, 'ac', 17);
    expect(d.overrides.ac).toEqual({ value: 17 });
    setOverride(d, 'speed.walk', 40);
    expect(d.overrides['speed.walk']).toEqual({ value: 40 });
    setOverride(d, 'ac', null);
    expect(d.overrides.ac).toBeUndefined();
    expect(d.overrides['speed.walk']).toEqual({ value: 40 });
  });
  it('replaces an earlier override and leaves a missing one alone', () => {
    const d = doc();
    setOverride(d, 'maxHp', 30);
    setOverride(d, 'maxHp', 35);
    expect(d.overrides.maxHp).toEqual({ value: 35 });
    setOverride(d, 'ac', null);
    expect(d.overrides.ac).toBeUndefined();
  });
});

describe('toggleInspiration', () => {
  it('flips on and off', () => {
    const d = doc();
    const before = d.play.inspiration;
    toggleInspiration(d);
    expect(d.play.inspiration).toBe(!before);
    toggleInspiration(d);
    expect(d.play.inspiration).toBe(before);
  });
});

describe('applyDeathSave', () => {
  it('a natural 20 stands up on 1 HP with the saves cleared', () => {
    const d = doc();
    d.play.currentHp = 0;
    d.play.deathSaves = { success: 1, fail: 2 };
    applyDeathSave(d, 20, 20);
    expect(d.play.currentHp).toBe(1);
    expect(d.play.deathSaves).toEqual({ success: 0, fail: 0 });
  });
  it('a natural 1 is two failures, to at most 3', () => {
    const d = doc();
    d.play.deathSaves = { success: 0, fail: 0 };
    applyDeathSave(d, 1, 1);
    expect(d.play.deathSaves.fail).toBe(2);
    applyDeathSave(d, 1, 1);
    expect(d.play.deathSaves.fail).toBe(3);
  });
  it('10 or more is a success, to at most 3', () => {
    const d = doc();
    d.play.deathSaves = { success: 2, fail: 0 };
    applyDeathSave(d, 10, 10);
    expect(d.play.deathSaves.success).toBe(3);
    applyDeathSave(d, 15, 17);
    expect(d.play.deathSaves.success).toBe(3);
  });
  it('below 10 is a failure, to at most 3', () => {
    const d = doc();
    d.play.deathSaves = { success: 0, fail: 2 };
    applyDeathSave(d, 9, 9);
    expect(d.play.deathSaves.fail).toBe(3);
    applyDeathSave(d, undefined, 3);
    expect(d.play.deathSaves.fail).toBe(3);
  });
  it('the total decides when the d20 is not known, and a modified 1 is not a natural 1', () => {
    const d = doc();
    d.play.deathSaves = { success: 0, fail: 0 };
    applyDeathSave(d, undefined, 12);
    expect(d.play.deathSaves).toEqual({ success: 1, fail: 0 });
    applyDeathSave(d, 2, 5);
    expect(d.play.deathSaves).toEqual({ success: 1, fail: 1 });
  });
});

describe('tapDeathSavePip', () => {
  it('fills up to the pip tapped', () => {
    const d = doc();
    d.play.deathSaves = { success: 0, fail: 0 };
    tapDeathSavePip(d, 'success', 2);
    expect(d.play.deathSaves.success).toBe(2);
    expect(d.play.deathSaves.fail).toBe(0);
  });
  it('a tap on a filled pip lowers to just under it', () => {
    const d = doc();
    d.play.deathSaves = { success: 0, fail: 3 };
    tapDeathSavePip(d, 'fail', 3);
    expect(d.play.deathSaves.fail).toBe(2);
    tapDeathSavePip(d, 'fail', 1);
    expect(d.play.deathSaves.fail).toBe(0);
  });
});

describe('toggleTurnSlot', () => {
  it('starts a turn record when there is none, then flips', () => {
    const d = doc();
    delete d.play.turn;
    toggleTurnSlot(d, 'bonus');
    expect(turnOf(d)).toEqual({ action: false, bonus: true, reaction: false });
    toggleTurnSlot(d, 'bonus');
    expect(turnOf(d)?.bonus).toBe(false);
  });
  it('keeps the rest of the turn', () => {
    const d = doc();
    d.play.turn = { action: false, bonus: false, reaction: false, attacks: 2 };
    toggleTurnSlot(d, 'action');
    expect(turnOf(d)).toMatchObject({ action: true, attacks: 2 });
  });
});

describe('toggleExtraUse', () => {
  it('adds a box used and removes it again', () => {
    const d = doc();
    delete d.play.turn;
    toggleExtraUse(d, 'Haste action', false);
    expect(turnOf(d)?.extra).toEqual(['Haste action']);
    toggleExtraUse(d, 'Other', false);
    expect(turnOf(d)?.extra).toEqual(['Haste action', 'Other']);
    toggleExtraUse(d, 'Haste action', true);
    expect(turnOf(d)?.extra).toEqual(['Other']);
    toggleExtraUse(d, 'Other', true);
    expect(turnOf(d)?.extra).toBeUndefined();
    expect(turnOf(d)).toEqual({ action: false, bonus: false, reaction: false });
  });
});

describe('setForetold', () => {
  it('replaces one pool numbers and keeps the others', () => {
    const d = doc();
    setForetold(d, 'portent', [3, 17]);
    setForetold(d, 'other', [5]);
    setForetold(d, 'portent', [9]);
    expect(d.play.foretold).toEqual({ portent: [9], other: [5] });
  });
});

describe('startNewTurn', () => {
  it('resets the economy and has nothing to say on a plain turn', () => {
    const d = doc();
    d.play.turn = { action: true, bonus: true, reaction: true, attacks: 2, once: ['x'] };
    const said = startNewTurn(d, HP);
    expect(said).toBeNull();
    expect(turnOf(d)).toEqual({ action: false, bonus: false, reaction: false });
  });
  it('says the extra boxes it gave back', () => {
    const d = doc();
    d.play.turn = { action: true, bonus: false, reaction: false, extra: ['Haste action'] };
    const said = startNewTurn(d, HP);
    expect(turnOf(d)).toEqual({ action: false, bonus: false, reaction: false });
    expect(said).toEqual({ title: 'New turn', detail: 'Haste action ready again', tone: 'info' });
  });
});
