/**
 * What a class page lists beside its features (review finding 43): its level
 * table (proficiency bonus and the class's own columns, such as Rages or spell
 * slots). Plain data in, strings out. Its starting proficiencies are in
 * `data5e/classProficiencies.ts`, shared with the creator.
 */
import type { Entity } from '@/data5e/copyMod';
import { signed } from '@/lib/signed';

/** One column group of a class's table, as the data has it. */
interface TableGroup {
  title?: string;
  colLabels: string[];
  rows: unknown[][];
  /** Spell slots, where a 0 is a slot level not reached yet. */
  slots: boolean;
}

function tableGroups(e: Entity): TableGroup[] {
  if (!Array.isArray(e.classTableGroups)) return [];
  return e.classTableGroups.flatMap((g): TableGroup[] => {
    if (typeof g !== 'object' || g === null) return [];
    const { title, colLabels, rows, rowsSpellProgression } = g as Record<string, unknown>;
    if (!Array.isArray(colLabels)) return [];
    const slots = Array.isArray(rowsSpellProgression);
    const body = slots ? rowsSpellProgression : rows;
    if (!Array.isArray(body)) return [];
    return [
      {
        title: typeof title === 'string' ? title : undefined,
        colLabels: colLabels.map(String),
        rows: body.map((r) => (Array.isArray(r) ? r : [])),
        slots,
      },
    ];
  });
}

/** A table cell as the book prints it: a number, a die, a bonus, or text. */
export function cellText(value: unknown, slots = false): string {
  if (typeof value === 'number') return slots && value === 0 ? '-' : String(value);
  if (typeof value === 'string') return value === '' ? '-' : value;
  if (typeof value !== 'object' || value === null) return '-';
  const v = value as { type?: unknown; value?: unknown; toRoll?: unknown };
  if (v.type === 'dice' && Array.isArray(v.toRoll)) {
    return v.toRoll
      .map((d: { number?: number; faces?: number }) => `${d.number ?? 1}d${d.faces ?? '?'}`)
      .join(' + ');
  }
  if (v.type === 'bonus' && typeof v.value === 'number') return signed(v.value);
  if (v.type === 'bonusSpeed' && typeof v.value === 'number') {
    return v.value === 0 ? '-' : `+${v.value} ft.`;
  }
  return typeof v.value === 'number' || typeof v.value === 'string' ? String(v.value) : '-';
}

/** The proficiency bonus at a class level, which every class shares. */
export const proficiencyBonus = (level: number) => 2 + Math.floor((level - 1) / 4);

/** A class's level table: its column groups and a row per level, 1 to 20. */
export interface ClassTable {
  /** Each group with its columns; a title spans its columns in a second header row. */
  groups: ReadonlyArray<{ title?: string; labels: readonly string[] }>;
  /** Per level, the cells of every group in order, already in words. */
  rows: ReadonlyArray<{ level: number; cells: readonly string[] }>;
}

export function classTable(e: Entity): ClassTable {
  const groups = tableGroups(e);
  const rows = Array.from({ length: 20 }, (_, i) => ({
    level: i + 1,
    cells: groups.flatMap((g) => g.colLabels.map((_, c) => cellText(g.rows[i]?.[c], g.slots))),
  }));
  return { groups: groups.map((g) => ({ title: g.title, labels: g.colLabels })), rows };
}
