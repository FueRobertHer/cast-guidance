import { describe, expect, it } from 'vitest';
import {
  importsOf,
  isTestFile,
  layerOf,
  srcKeyed,
  targetOf,
} from '../../tests-fixtures/sourceImports';

/**
 * Architecture guard for the shared UI kit. `src/ui` holds pieces any screen
 * can use, so it must not reach up into `src/features`: a feature imports the
 * kit, never the other way round. Lazy `import()` and `import type` count
 * too; an inline type reference (`typeof import('x')`) is not seen, as in the
 * other architecture tests.
 *
 * `src/ui` importing `src/stores` (banners, toasts) is a separate design
 * question and is not checked here.
 *
 * Code that crossed the line before this test existed is listed below, each
 * import exactly. The list may only shrink: a new crossing fails, and so does
 * an entry the code no longer has, so fixing one means deleting its line.
 */

const sources = srcKeyed(
  import.meta.glob('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >,
  'ui',
);

/** Crossings on main when the rule was added (2026-12-01): `file -> specifier`. */
const KNOWN = new Set([
  // The roll toast opens the table rule sheet from Settings, loaded lazily.
  'ui/RollToast.tsx -> @/features/settings/RuleSheet',
]);

function crossings(): string[] {
  const found: string[] = [];
  for (const [file, text] of sources) {
    if (isTestFile(file)) continue;
    for (const { spec, computed } of importsOf(text, file)) {
      if (computed) {
        found.push(`${file} -> import(${spec}) (computed: cannot be checked)`);
        continue;
      }
      const target = targetOf(spec, file);
      if (target !== undefined && layerOf(target) === 'features') found.push(`${file} -> ${spec}`);
    }
  }
  return found.sort();
}

describe('ui architecture boundary', () => {
  it('scans a non-trivial set of ui source files', () => {
    expect([...sources.keys()].filter((f) => !isTestFile(f)).length).toBeGreaterThan(20);
  });

  it('imports nothing from features, past the known list', () => {
    expect(crossings().filter((c) => !KNOWN.has(c))).toEqual([]);
  });

  it('lists no known crossing the code no longer has', () => {
    const now = new Set(crossings());
    expect([...KNOWN].filter((c) => !now.has(c))).toEqual([]);
  });
});
