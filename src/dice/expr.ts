/**
 * Small readings of a dice expression, kept in one place so the sheet, the
 * engine and the Workshop read a die the same way.
 *
 * Relative imports only: the data audit runs the spell rolls that use these
 * under plain Bun.
 */
import { parseDice } from './parse';

/**
 * One group of dice written alone, `2d6`, or `d6` for one die: its count and
 * sides. Anything else (a sum, a number, spaces) is undefined.
 */
export function singleDie(expr: string): { count: number; sides: number } | undefined {
  const m = /^(\d*)d(\d+)$/i.exec(expr);
  if (m === null) return undefined;
  return { count: Number(m[1] || 1), sides: Number(m[2]) };
}

/**
 * A dice expression's average, each die at its mean (`2d6 + 1` is 8), or
 * undefined when the dice parser refuses it. A keep or drop suffix and a
 * multiplier are not counted: dice and flat numbers are summed as written.
 */
export function averageOf(expr: string): number | undefined {
  try {
    return parseDice(expr).terms.reduce(
      (n, t) => n + t.sign * (t.kind === 'mod' ? t.value : (t.count * (t.sides + 1)) / 2),
      0,
    );
  } catch {
    return undefined;
  }
}

/**
 * A modifier to put after dice in an expression: "+3", "+0", "-1", with the
 * ASCII hyphen the dice parser reads. A number shown on screen takes `signed`
 * (`lib/signed.ts`) instead, with its true minus sign.
 */
export function diceMod(n: number): string {
  return `${n >= 0 ? '+' : ''}${n}`;
}

/** A d20 test's expression with its modifier: "1d20+5", "1d20-1". */
export function d20Expr(mod: number): string {
  return `1d20${diceMod(mod)}`;
}
