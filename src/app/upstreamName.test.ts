// @vitest-environment node
/**
 * No screen names the upstream data project (ADR-001 D6, and the house rule in
 * CLAUDE.md). Every string literal, template piece and JSX text in production
 * source is read with the TypeScript parser, so comments, which may name it,
 * are left alone. Files are loaded raw through `import.meta.glob`, as in
 * `src/architecture.test.ts`.
 */
import ts from 'typescript-api';
import { describe, expect, it } from 'vitest';

const rawSources = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const NAME = /5\s?e\s?tools/i;

/** Files whose strings name the project without showing it, each with the reason. */
const NOT_SHOWN: Record<string, string> = {
  '/src/data5e/config.ts': 'the download and release list URLs',
  '/src/data5e/entries/inlineTags.ts':
    'the name of the data’s own inline link tag; the tag renders its display text',
};

/** The strings in `source` that name the project, with their line numbers. */
function namingStrings(path: string, source: string): string[] {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const text =
      ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)
        ? node.text
        : undefined;
    if (text !== undefined && NAME.test(text)) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      found.push(`${path}:${line}: ${text.trim().slice(0, 80)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('the upstream data project on screen', () => {
  it('is named in no production string outside the files that never show it', () => {
    const found = Object.entries(rawSources)
      .filter(([path]) => !/\.test\.tsx?$/.test(path) && !(path in NOT_SHOWN))
      .flatMap(([path, source]) => namingStrings(path, source));
    expect(found).toEqual([]);
  });

  it('keeps each exception honest: the file still has the strings it is excused for', () => {
    for (const path of Object.keys(NOT_SHOWN)) {
      const source = rawSources[path];
      expect(source, path).toBeDefined();
      expect(namingStrings(path, source ?? ''), path).not.toEqual([]);
    }
  });

  it('reads JSX text, string literals and template pieces, and skips comments', () => {
    const source = [
      '// 5etools in a line comment',
      '/* 5etools in a block comment */',
      "const a = 'from 5etools';",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: source text for the parser
      'const b = `x ${a} 5eTools`;',
      'const c = <p>Written as 5etools writes them</p>;',
    ].join('\n');
    expect(namingStrings('/src/x.tsx', source).map((s) => s.split(':')[1])).toEqual([
      '3',
      '4',
      '5',
    ]);
  });
});
