/**
 * Import specifiers read from source text, for the architecture test
 * (`src/architecture.test.ts`). It loads its sources with `import.meta.glob`
 * (raw), so nothing here needs Node; this only parses (with the TypeScript
 * parser) and resolves.
 * Paths are relative to `src/`, with forward slashes (`engine/derive.ts`).
 */

import ts from 'typescript-api';

export interface Import {
  spec: string;
  /** `import type` or `export type`: erased before the code runs. */
  typeOnly: boolean;
  /**
   * A load whose target is not a literal (`import(name)`): `spec` is its
   * source text, and nothing here can say what it loads.
   */
  computed?: boolean;
  /**
   * `new URL('x', import.meta.url)`: names a file (a worker or an asset)
   * without loading its code into this module.
   */
  url?: boolean;
  /**
   * What an import or a re-export takes from the module, each by the name the
   * module exports it under (`a` for `import { a as b }`, `default` for a
   * default import), or `*` where it can reach anything there: a namespace
   * import, `export *`, `require` or `import()`. Empty for `import 'x'`; left
   * out for a URL.
   */
  names?: readonly string[];
}

const isLiteral = (
  n: ts.Node | undefined,
): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
  n !== undefined && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));

/** {@link Import.names} of an import's clause: nothing for `import 'x'`. */
function importedNames(clause: ts.ImportClause | undefined): string[] {
  if (clause === undefined) return [];
  const out = clause.name === undefined ? [] : ['default'];
  const bindings = clause.namedBindings;
  if (bindings === undefined) return out;
  if (ts.isNamespaceImport(bindings)) return [...out, '*'];
  return [...out, ...bindings.elements.map((e) => (e.propertyName ?? e.name).text)];
}

/** {@link Import.names} of a re-export: all of it for `export *` and `export * as x`. */
function exportedNames(clause: ts.NamedExportBindings | undefined): string[] {
  if (clause === undefined || ts.isNamespaceExport(clause)) return ['*'];
  return clause.elements.map((e) => (e.propertyName ?? e.name).text);
}

const isImportMetaUrl = (n: ts.Node | undefined) =>
  n !== undefined &&
  ts.isPropertyAccessExpression(n) &&
  n.name.text === 'url' &&
  ts.isMetaProperty(n.expression) &&
  n.expression.keywordToken === ts.SyntaxKind.ImportKeyword;

/**
 * Every module a file loads, read from its syntax tree, so comments, strings
 * and types are never mistaken for imports:
 *
 * - `import ... from 'x'`, `import 'x'`, `export ... from 'x'` and
 *   `import x = require('x')`; with `type` on the statement, type-only. An
 *   `import { type Y } from 'x'` still loads `x` (verbatimModuleSyntax keeps
 *   it as `import {} from 'x'`).
 * - `import('x')`, whatever comments sit inside the parentheses; a computed
 *   `import(name)` is marked `computed`.
 * - `new URL('x', import.meta.url)`, how a worker or asset is named.
 *
 * `typeof import('x')` is a type, so it is not here.
 */
export function importsOf(source: string, fileName = 'source.ts'): Import[] {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false, kind);
  const out: Import[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && isLiteral(node.moduleSpecifier)) {
      out.push({
        spec: node.moduleSpecifier.text,
        typeOnly: node.importClause?.isTypeOnly ?? false,
        names: importedNames(node.importClause),
      });
    } else if (ts.isExportDeclaration(node) && isLiteral(node.moduleSpecifier)) {
      out.push({
        spec: node.moduleSpecifier.text,
        typeOnly: node.isTypeOnly,
        names: exportedNames(node.exportClause),
      });
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      isLiteral(node.moduleReference.expression)
    ) {
      out.push({
        spec: node.moduleReference.expression.text,
        typeOnly: node.isTypeOnly,
        names: ['*'],
      });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      out.push(
        isLiteral(arg)
          ? { spec: arg.text, typeOnly: false, names: ['*'] }
          : { spec: arg?.getText(file) ?? '', typeOnly: false, computed: true, names: ['*'] },
      );
    } else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'URL'
    ) {
      const [spec, base] = node.arguments ?? [];
      if (isLiteral(spec) && isImportMetaUrl(base)) {
        out.push({ spec: spec.text, typeOnly: false, url: true });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

/** Collapse `.` and `..` segments of a POSIX path. */
function normalize(p: string): string {
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out.join('/');
}

/**
 * Where a relative or `@/` specifier points, relative to `src/`, without an
 * extension check; undefined for a package.
 */
export function targetOf(spec: string, from: string): string | undefined {
  if (spec.startsWith('@/')) return normalize(spec.slice(2));
  if (!spec.startsWith('.')) return undefined;
  return normalize(`${from.slice(0, from.lastIndexOf('/'))}/${spec}`);
}

/** The file a target names among `files`, trying the extensions a bundler would. */
export function resolveIn(target: string, files: ReadonlySet<string>): string | undefined {
  for (const candidate of [
    target,
    `${target}.ts`,
    `${target}.tsx`,
    `${target}/index.ts`,
    `${target}/index.tsx`,
  ]) {
    if (files.has(candidate)) return candidate;
  }
  return undefined;
}

/** The top `src/` folder a path is in: `data5e` for `data5e/audit/x.ts`, `app` for `app`. */
export const layerOf = (srcPath: string) => srcPath.split('/')[0] ?? '';

/** Glob keys relative to a folder under `src/` (`./x.ts`, `../lib/y.ts`) as `src/` paths. */
export function srcKeyed(sources: Record<string, string>, folder: string): Map<string, string> {
  return new Map(
    Object.entries(sources).map(([key, text]) => [normalize(`${folder}/${key}`), text]),
  );
}

export const isTestFile = (p: string) => /\.test\.tsx?$/.test(p);

/** npm packages of the UI framework and its widgets, and of browser storage. */
export const UI_PACKAGES = [
  'react',
  'react-dom',
  'react-router',
  'react-router-dom',
  'dexie-react-hooks',
  'zustand',
  'vaul',
  'lucide-react',
  '@tanstack/react-virtual',
  '@vercel/analytics/react',
  'virtual:pwa-register/react',
];

export const matchesPackage = (spec: string, pkg: string) =>
  spec === pkg || spec.startsWith(`${pkg}/`);
