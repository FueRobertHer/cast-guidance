// What a folded Play card says in its heading (DS-001 PlaySection): the slots
// left, counted as the slot grid's cells count them, and what is left of the
// character's pools, never a sum that adds one pool's points to another's uses.
import { describe, expect, it } from 'vitest';
import {
  type DerivedResource,
  emptyPlayState,
  type PlayState,
  type SpellcastingBlock,
} from '@/engine/types';
import { slotsLeft } from '@/features/sheet/SpellSlots';
import { resourcesSummary } from './ResourcesCard';

function block(over: Partial<SpellcastingBlock> & { classUid: string }): SpellcastingBlock {
  return { className: over.classUid, slots: [], ...over } as SpellcastingBlock;
}

function play(over: Partial<PlayState> = {}): PlayState {
  return { ...emptyPlayState(), ...over };
}

describe('slotsLeft', () => {
  it('counts the leveled pool once, however many classes share it, and each pact class', () => {
    const cleric = block({ classUid: 'Cleric', slots: [4, 3, 2] });
    const wizard = block({ classUid: 'Wizard', slots: [4, 3, 2] });
    const warlock = block({ classUid: 'Warlock', pactSlots: { level: 3, count: 2 } });
    const spent = play({ slotsSpent: [1, 0, 2], pactSlotsSpent: 1 });

    expect(slotsLeft([cleric, wizard, warlock], spent)).toEqual({ left: 7, total: 11 });
  });

  it('takes the pool from the first class that has one', () => {
    const warlock = block({ classUid: 'Warlock', pactSlots: { level: 1, count: 1 } });
    const sorcerer = block({ classUid: 'Sorcerer', slots: [2] });

    expect(slotsLeft([warlock, sorcerer], play())).toEqual({ left: 3, total: 3 });
  });

  it('never counts a level spent past its slots below none', () => {
    const mage = block({ classUid: 'Mage', slots: [2, 1] });

    expect(slotsLeft([mage], play({ slotsSpent: [3, 0] }))).toEqual({ left: 1, total: 3 });
  });

  it('says a caster with no slots has none', () => {
    expect(slotsLeft([block({ classUid: 'Mage' })], play())).toEqual({ left: 0, total: 0 });
  });
});

describe('resourcesSummary', () => {
  const pool = (label: string, max: number): DerivedResource => ({
    key: label.toLowerCase(),
    label,
    max,
    resetOn: 'long',
    origin: 'Test',
  });
  const used = (spent: Record<string, number>) => (key: string) => spent[key] ?? 0;

  it('says what is left of a lone pool', () => {
    const channel = [pool('Channel Divinity', 2)];
    expect(resourcesSummary(channel, used({}))).toBe('2 of 2 Channel Divinity');
    expect(resourcesSummary(channel, used({ 'channel divinity': 2 }))).toBe(
      '0 of 2 Channel Divinity',
    );
  });

  it('counts the pools with something left, never adding points to uses', () => {
    const pools = [pool('Lay on Hands', 25), pool('Channel Divinity', 2), pool('Second Wind', 1)];
    expect(resourcesSummary(pools, used({ 'second wind': 1, 'lay on hands': 5 }))).toBe(
      '2 of 3 with uses left',
    );
  });
});
