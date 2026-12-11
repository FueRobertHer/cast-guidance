import { describe, expect, it } from 'vitest';
import type { AppTableRules } from '@/stores/tableRules';
import { engineContextFor, entityLookup } from './engineAdapter';
import { EntityRegistry, normalizeDataset } from './normalize';

describe('engineContextFor', () => {
  it('delegates get/byType to the registry', () => {
    const reg = new EntityRegistry();
    reg.addAll('spell', [
      { name: 'Fireball', source: 'PHB' },
      { name: 'Shield', source: 'PHB' },
    ]);
    const ctx = engineContextFor(reg);

    expect(ctx.get('spell', 'Fireball', 'PHB')).toMatchObject({ name: 'Fireball' });
    expect(ctx.get('spell', 'Missing', 'PHB')).toBeUndefined();
    expect(ctx.byType('spell')).toHaveLength(2);
    expect(ctx.byType('feat')).toEqual([]);
  });

  it('is one object per registry and rules, so a memo keyed on it holds', () => {
    const reg = new EntityRegistry();
    const rules: AppTableRules = { flanking: 'advantage' };
    const ctx = engineContextFor(reg, rules);
    expect(engineContextFor(reg, rules)).toBe(ctx);
    // A character the registry suits reads the registry itself, so its context too.
    expect(engineContextFor(reg, rules, { id: 'c1' })).toBe(ctx);
    // The app's rules as they are now: the same object while they stay.
    expect(engineContextFor(reg)).toBe(engineContextFor(reg));
  });

  it('is a new object for another registry or other rules', () => {
    const reg = new EntityRegistry();
    const rules: AppTableRules = { flanking: 'advantage' };
    const ctx = engineContextFor(reg, rules);
    const elsewhere = engineContextFor(new EntityRegistry(), rules);
    expect(elsewhere).not.toBe(ctx);
    expect(elsewhere.rules).toBe(rules);
    const chosen: AppTableRules = { critDamage: 'doubleTotal' };
    const other = engineContextFor(reg, chosen);
    expect(other).not.toBe(ctx);
    expect(other.rules).toBe(chosen);
  });

  it('says the built-in rules failed once its registry says so', () => {
    const reg = new EntityRegistry();
    const rules: AppTableRules = {};
    expect(engineContextFor(reg, rules).ruleSetsFailed).toBeUndefined();
    reg.setRuleSets([], true);
    expect(engineContextFor(reg, rules).ruleSetsFailed).toBe(true);
  });
});

describe('entityLookup', () => {
  it('is one object per registry, reading it as it is now', () => {
    const reg = new EntityRegistry();
    const lookup = entityLookup(reg);
    expect(entityLookup(reg)).toBe(lookup);
    expect(entityLookup(new EntityRegistry())).not.toBe(lookup);
    reg.addAll('item', [{ name: 'Rod of Sparks', source: 'HB' }]);
    expect(lookup.get('item', 'Rod of Sparks', 'HB')).toMatchObject({ name: 'Rod of Sparks' });
    expect(lookup.byType('item')).toHaveLength(1);
  });

  it('tells an entry the free rules hide from a missing one, for entry types alone', () => {
    const reg = normalizeDataset(
      new Map([
        [
          'feats.json',
          {
            feat: [
              { name: 'Grappler', source: 'PHB', srd: true },
              { name: 'Alert', source: 'PHB' },
            ],
          },
        ],
      ]),
      { scope: 'srd' },
    );
    const lookup = entityLookup(reg);
    expect(lookup.get('feat', 'Alert', 'PHB')).toBeUndefined();
    expect(lookup.isShelved?.('feat', 'Alert', 'PHB')).toBe(true);
    expect(lookup.isShelved?.('feat', 'Grappler', 'PHB')).toBe(false);
    expect(lookup.isShelved?.('feat', 'Lucky', 'PHB')).toBe(false);
    expect(lookup.isShelved?.('not-a-type', 'Alert', 'PHB')).toBe(false);
    expect(engineContextFor(reg, {}).isShelved?.('feat', 'Alert', 'PHB')).toBe(true);
  });
});
