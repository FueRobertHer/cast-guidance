/**
 * Built-in rule rows that match nothing in a release. A row's keys name the
 * entries it is for (`stunning strike|monk`, `trait:integrated protection`),
 * so when the data renames or drops an entry, its row goes on sitting in
 * `src/rules/` and never fires. This counts those rows so a rename is seen.
 *
 * The match is deliberately loose: a key matches when its name is the name of
 * some entry, and every other part of it (a book, a class, a subclass) is a
 * book code or the name of some entry. It cannot say a row is bound to the
 * right entry, only that its words still exist. A row it reports has a name or
 * a book that the release no longer holds.
 *
 * Counts only, like the reprint and spend counts: nothing here fails a check.
 *
 * Relative imports only: `scripts/data-audit.ts` loads this under plain Bun.
 */

import type { Entity } from '../data5e/copyMod';
import { ENTITY_TYPES, type EntityType } from '../data5e/normalize';
import type { RULE_SET_TYPE } from '../engine/castGuidance';
import { readRuleSet } from '../engine/effects/mechanics';

export interface RuleRowCounts {
  /** Rows in the built-in rule sets. */
  rows: number;
  /** Rows none of whose keys names an entry of the release. */
  unmatched: number;
  /** The first few unmatched rows, as `part: first key`. */
  examples: string[];
}

/** How many unmatched rows the report lists. */
export const RULE_ROW_EXAMPLES = 8;

/** A registry that lists its entries by type. */
export interface EntriesByType {
  byType(type: EntityType | typeof RULE_SET_TYPE): readonly Entity[];
}

/** Every name and book code in a release, lower case: what a row's keys are read against. */
export interface KnownWords {
  names: ReadonlySet<string>;
  /** Names, plus book codes and subclass short names. */
  qualifiers: ReadonlySet<string>;
}

/** The `name` of every named entry nested in `value`: a species' traits. */
function nestedNames(value: unknown, into: Set<string>): void {
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const next = stack.pop();
    if (Array.isArray(next)) stack.push(...next);
    else if (next !== null && typeof next === 'object') {
      const record = next as Record<string, unknown>;
      if (typeof record.name === 'string') into.add(record.name.toLowerCase());
      stack.push(...Object.values(record));
    }
  }
}

export function knownWords(registry: EntriesByType): KnownWords {
  const names = new Set<string>();
  const qualifiers = new Set<string>();
  for (const type of ENTITY_TYPES) {
    for (const e of registry.byType(type)) {
      if (typeof e.name === 'string') names.add(e.name.toLowerCase());
      if (typeof e.source === 'string') qualifiers.add(e.source.toLowerCase());
      if (typeof e.shortName === 'string') qualifiers.add(e.shortName.toLowerCase());
      // A species' traits are rows' `trait:` keys, and they are entries of the species.
      if (type === 'race' || type === 'subrace') nestedNames(e.entries, names);
    }
  }
  for (const name of names) qualifiers.add(name);
  return { names, qualifiers };
}

/** Whether one row key (an optional `part:` prefix, a name, then qualifiers) is read against these words. */
export function keyMatches(key: string, words: KnownWords): boolean {
  const [name, ...rest] = key.replace(/^[a-z]+:/, '').split('|');
  if (name === undefined || !words.names.has(name.trim())) return false;
  return rest.every((q) => words.qualifiers.has(q.trim()));
}

/** Count the rows of `sets` none of whose keys matches, and name the first few. */
export function countUnmatchedRows(
  sets: readonly Entity[],
  words: KnownWords,
  examples = RULE_ROW_EXAMPLES,
): RuleRowCounts {
  const counts: RuleRowCounts = { rows: 0, unmatched: 0, examples: [] };
  for (const set of sets) {
    for (const row of readRuleSet(set).rows) {
      counts.rows++;
      if (row.keys.some((key) => keyMatches(key, words))) continue;
      counts.unmatched++;
      if (counts.examples.length < examples) counts.examples.push(`${row.part}: ${row.keys[0]}`);
    }
  }
  return counts;
}

export function ruleRowCounts(registry: EntriesByType, ruleSets: readonly Entity[]): RuleRowCounts {
  return countUnmatchedRows(ruleSets, knownWords(registry));
}
