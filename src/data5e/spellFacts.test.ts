import { describe, expect, it } from 'vitest';
import type { Entity } from './copyMod';
import {
  hasSpellAttack,
  hasVerbal,
  needsConcentration,
  spellAttackKinds,
  spellAttackRange,
} from './spellFacts';

const spell = (fields: Record<string, unknown>): Entity => ({ name: 'Test', ...fields });

describe('spell attacks', () => {
  it('reads the kinds the file lists, and none from a missing or malformed field', () => {
    expect(spellAttackKinds(spell({ spellAttack: ['M', 'R'] }))).toEqual(['M', 'R']);
    expect(spellAttackKinds(spell({ spellAttack: 'R' }))).toEqual([]);
    expect(spellAttackKinds(spell({}))).toEqual([]);
    expect(spellAttackKinds(undefined)).toEqual([]);
  });

  it('makes an attack for any kind listed, even one it cannot name', () => {
    expect(hasSpellAttack(spell({ spellAttack: ['R'] }))).toBe(true);
    expect(hasSpellAttack(spell({ spellAttack: ['O'] }))).toBe(true);
    expect(hasSpellAttack(spell({ spellAttack: [] }))).toBe(false);
    expect(hasSpellAttack(undefined)).toBe(false);
  });

  it('has a range only when it makes the one kind, melee or ranged', () => {
    expect(spellAttackRange(spell({ spellAttack: ['M'] }))).toBe('melee');
    expect(spellAttackRange(spell({ spellAttack: ['R', 'R'] }))).toBe('ranged');
    expect(spellAttackRange(spell({ spellAttack: ['M', 'R'] }))).toBeUndefined();
    expect(spellAttackRange(spell({ spellAttack: ['O'] }))).toBeUndefined();
    expect(spellAttackRange(spell({}))).toBeUndefined();
  });
});

describe('components and duration', () => {
  it('has a verbal component only where the file says so', () => {
    expect(hasVerbal(spell({ components: { v: true, s: true } }))).toBe(true);
    expect(hasVerbal(spell({ components: { s: true } }))).toBe(false);
    expect(hasVerbal(spell({ components: { v: 'yes' } }))).toBe(false);
    expect(hasVerbal(undefined)).toBe(false);
  });

  it('needs concentration where any of its durations does', () => {
    const timed = { type: 'timed', duration: { type: 'minute', amount: 1 } };
    expect(needsConcentration(spell({ duration: [{ ...timed, concentration: true }] }))).toBe(true);
    expect(
      needsConcentration(
        spell({ duration: [{ type: 'instant' }, { ...timed, concentration: true }] }),
      ),
    ).toBe(true);
    expect(needsConcentration(spell({ duration: [timed] }))).toBe(false);
    expect(needsConcentration(spell({ duration: [null] }))).toBe(false);
    expect(needsConcentration(spell({ duration: { concentration: true } }))).toBe(false);
    expect(needsConcentration(undefined)).toBe(false);
  });
});
