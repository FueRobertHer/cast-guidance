import { describe, expect, it } from 'vitest';
import type { Entity } from '../data5e/copyMod';
import type { EntityType } from '../data5e/normalize';
import { RULE_SET_TYPE } from '../engine/castGuidance';
import { countUnmatchedRows, type EntriesByType, keyMatches, knownWords } from './ruleRows';

function registry(entries: Partial<Record<EntityType, Entity[]>>): EntriesByType {
  return { byType: (type) => (type === RULE_SET_TYPE ? [] : (entries[type] ?? [])) };
}

const release = registry({
  feat: [{ name: 'Lucky', source: 'PHB' }],
  class: [{ name: 'Monk', source: 'PHB' }],
  classFeature: [{ name: 'Stunning Strike', source: 'PHB', className: 'Monk' }],
  subclass: [{ name: 'Wild Magic', shortName: 'Wild', source: 'PHB' }],
  race: [
    {
      name: 'Warforged',
      source: 'ERLW',
      entries: [{ type: 'entries', name: 'Integrated Protection', entries: ['text'] }],
    },
  ],
});
const words = knownWords(release);

const ruleSet = (...rows: Array<{ part: string; keys: string[] }>): Entity => ({
  type: RULE_SET_TYPE,
  v: 1,
  name: 'Test rules',
  rows: rows.map((r) => ({ ...r, effects: [] })),
});

describe('keyMatches', () => {
  it('reads a name and its qualifiers against the release, in any case', () => {
    expect(keyMatches('lucky|phb', words)).toBe(true);
    expect(keyMatches('stunning strike|monk', words)).toBe(true);
    expect(keyMatches('stunning strike|monk|phb', words)).toBe(true);
    expect(keyMatches('tides of chaos|wild', words)).toBe(false);
  });

  it('drops a part prefix and finds a species trait by name', () => {
    expect(keyMatches('trait:integrated protection', words)).toBe(true);
    expect(keyMatches('feat:lucky|phb', words)).toBe(true);
  });

  it('fails on a renamed entry or a book the release lacks', () => {
    expect(keyMatches('fortunate|phb', words)).toBe(false);
    expect(keyMatches('lucky|xyz', words)).toBe(false);
  });
});

describe('countUnmatchedRows', () => {
  it('counts rows none of whose keys match, and lists the first few', () => {
    const sets = [
      ruleSet(
        { part: 'curated', keys: ['lucky|phb'] },
        { part: 'curated', keys: ['fortunate|phb', 'monk|phb'] },
        { part: 'standing', keys: ['gone|phb'] },
        { part: 'curated', keys: ['also gone|phb'] },
      ),
    ];
    const counts = countUnmatchedRows(sets, words, 1);
    expect(counts.rows).toBe(4);
    expect(counts.unmatched).toBe(2);
    expect(counts.examples).toEqual(['standing: gone|phb']);
  });

  it('is zero for no rule sets', () => {
    expect(countUnmatchedRows([], words)).toEqual({ rows: 0, unmatched: 0, examples: [] });
  });
});
