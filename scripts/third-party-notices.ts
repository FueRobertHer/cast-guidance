/**
 * Third-party notices generator (LEGAL-001). Run after `bun run build`:
 *
 *   bun scripts/third-party-notices.ts           # writes THIRD_PARTY_NOTICES.md
 *   bun scripts/third-party-notices.ts --check   # fails when it is out of date
 *
 * Reads the two build records that `scripts/shippedModules.ts` writes to
 * `node_modules/.cache/cast-guidance/notices/` (Vite's `build.license` list
 * and the per-chunk module record), the emitted scripts and stylesheets in
 * `dist/`, and each shipped package's files under `node_modules/`. Also runs
 * the companion Vite build (with `VITE_ANALYTICS=vercel` when `dist/` is the
 * default build, or with analytics off when `dist/` is the analytics build)
 * into a temporary cache directory so both builds are checked and packages
 * that ship only with analytics on appear in their own section. The rules
 * live in `thirdPartyNotices.ts`. It also fails when `.vite/` exists in
 * either build's output: the records must never reach the deployed output.
 *
 * `--root <dir>` points it at another project directory (the tests use it).
 */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  ANALYTICS_ENV,
  ANALYTICS_VALUE,
  LICENSES_FILE,
  RECORDS_DIR,
  RECORDS_DIR_ENV,
  SHIPPED_MODULES_FILE,
} from './shippedModules.ts';
import {
  type BuildFile,
  buildNotices,
  checkNotices,
  collectInventory,
  type InventoryInput,
  mergeAnalyticsInventory,
  type PackageRecord,
  type PackageSource,
  parseOverrides,
  renderNotices,
} from './thirdPartyNotices.ts';

const LICENSE_FILE = /^(licen[cs]e|copying)/i;
const NOTICE_FILE = /^notice/i;
const THIRD_PARTY_FILE = /^third[-_]party[-_]licen[cs]es?(\.|$)/i;

function readText(file: string): string {
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

/** The first matching file in `dir`, in sorted order so the pick is stable. */
function findFile(dir: string, pattern: RegExp): string | undefined {
  const name = readdirSync(dir)
    .filter((entry) => pattern.test(entry) && statSync(path.join(dir, entry)).isFile())
    .sort()[0];
  return name === undefined ? undefined : path.join(dir, name);
}

/** Reads packages from `node_modules` under `root`. */
export function fileSystemSource(root: string): PackageSource {
  const cache = new Map<string, PackageRecord | undefined>();
  const read = (dir: string): PackageRecord | undefined => {
    if (cache.has(dir)) return cache.get(dir);
    const full = path.join(root, dir);
    const manifestPath = path.join(full, 'package.json');
    let record: PackageRecord | undefined;
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readText(manifestPath)) as Record<string, unknown>;
      if (typeof manifest.name === 'string') {
        // No made-up version: the notices name exactly what ships.
        if (typeof manifest.version !== 'string' || manifest.version === '') {
          throw new Error(`${dir}/package.json (${manifest.name}) has no version.`);
        }
        const licenseFile = findFile(full, LICENSE_FILE);
        const noticeFile = findFile(full, NOTICE_FILE);
        const thirdPartyFile = findFile(full, THIRD_PARTY_FILE);
        record = {
          name: manifest.name,
          version: manifest.version,
          ...(typeof manifest.license === 'string' ? { identifier: manifest.license.trim() } : {}),
          ...(licenseFile ? { licenseText: readText(licenseFile).trim() } : {}),
          ...(noticeFile ? { noticeText: readText(noticeFile).trim() } : {}),
          ...(thirdPartyFile ? { thirdPartyText: readText(thirdPartyFile).trim() } : {}),
        };
      }
    }
    cache.set(dir, record);
    return record;
  };
  return {
    read,
    // The nearest package.json with a `name`, as Vite's license plugin finds
    // it: nested ones such as `dist/es5/package.json` only set the module type.
    ownerOf(moduleId) {
      let dir = path.posix.dirname(moduleId);
      while (dir !== '.' && dir !== '/' && path.posix.basename(dir) !== 'node_modules') {
        if (read(dir)) return dir;
        dir = path.posix.dirname(dir);
      }
      return undefined;
    },
  };
}

/** Every file under `dir` with one of `extensions`, as `dir`-relative posix paths. */
function walk(dir: string, extensions: string[], base = dir): BuildFile[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) return walk(full, extensions, base);
      if (!extensions.some((extension) => name.endsWith(extension))) return [];
      return [{ path: path.relative(base, full).split(path.sep).join('/'), text: readText(full) }];
    });
}

export interface BuildOutput {
  distDir: string;
  licensesPath: string;
  modulesPath: string;
  cleanup?: () => void;
}

export type CompanionBuilder = (root: string, analytics: boolean) => BuildOutput;

function runViteBuild(root: string, analytics: boolean): BuildOutput {
  const cacheParent = path.join(root, path.dirname(RECORDS_DIR));
  mkdirSync(cacheParent, { recursive: true });
  const tempDir = mkdtempSync(path.join(cacheParent, 'notices-variant-'));
  const distDir = path.join(tempDir, 'dist');
  const recordsDir = path.join(tempDir, 'records');
  const cleanup = () => rmSync(tempDir, { recursive: true, force: true });
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(process.execPath, [viteBin, 'build', '--outDir', distDir], {
    cwd: root,
    env: {
      ...process.env,
      [ANALYTICS_ENV]: analytics ? ANALYTICS_VALUE : 'off',
      [RECORDS_DIR_ENV]: recordsDir,
    },
    encoding: 'utf8',
    shell: false,
  });
  if (result.error || result.status !== 0) {
    cleanup();
    const label = analytics ? `${ANALYTICS_ENV}=${ANALYTICS_VALUE}` : 'default';
    const detail =
      result.error?.message ??
      (result.stderr.trim() ||
        result.stdout.trim() ||
        (result.signal
          ? `terminated by ${result.signal}`
          : `exited with status ${String(result.status)}`));
    throw new Error(`Could not run the ${label} build for notices.\n${detail}`);
  }
  return {
    distDir,
    licensesPath: path.join(recordsDir, LICENSES_FILE),
    modulesPath: path.join(recordsDir, SHIPPED_MODULES_FILE),
    cleanup,
  };
}

function readAnalyticsFlag(shippedModules: unknown, label: string): boolean {
  if (
    typeof shippedModules !== 'object' ||
    shippedModules === null ||
    Array.isArray(shippedModules)
  ) {
    throw new Error(
      label === 'dist'
        ? `${RECORDS_DIR}/${SHIPPED_MODULES_FILE} is malformed. Run \`bun run build\` first.`
        : `Companion build (${label}) wrote a malformed ${SHIPPED_MODULES_FILE}.`,
    );
  }
  const analytics = (shippedModules as Record<string, unknown>).analytics;
  if (typeof analytics !== 'boolean') {
    throw new Error(
      label === 'dist'
        ? `${RECORDS_DIR}/${SHIPPED_MODULES_FILE} is missing a boolean \`analytics\` flag. Run \`bun run build\` first.`
        : `Companion build (${label}) did not record a boolean \`analytics\` flag in ${SHIPPED_MODULES_FILE}.`,
    );
  }
  return analytics;
}

function readBuildInput(
  build: BuildOutput,
  label: string,
): { input: InventoryInput; analytics: boolean } {
  // Deployed as is, so a leaked record would be public. The collector takes
  // Vite's license list out of the bundle; this catches it coming back.
  if (existsSync(path.join(build.distDir, '.vite'))) {
    throw new Error(
      `${label}/.vite/ exists, so build records would be deployed. The collector in scripts/shippedModules.ts should keep them out of dist/.`,
    );
  }
  if (!existsSync(build.licensesPath) || !existsSync(build.modulesPath)) {
    throw new Error(
      label === 'dist'
        ? `${RECORDS_DIR}/${LICENSES_FILE} or ${SHIPPED_MODULES_FILE} is missing. Run \`bun run build\` first.`
        : `Companion build (${label}) did not write ${LICENSES_FILE} and ${SHIPPED_MODULES_FILE}.`,
    );
  }
  const shippedModules: unknown = JSON.parse(readText(build.modulesPath));
  return {
    analytics: readAnalyticsFlag(shippedModules, label),
    input: {
      viteLicenses: JSON.parse(readText(build.licensesPath)),
      shippedModules,
      jsFiles: walk(build.distDir, ['.js']),
      cssFiles: walk(build.distDir, ['.css']),
    },
  };
}

export interface RunResult {
  exitCode: 0 | 1;
  message: string;
}

export function run(
  root: string,
  check: boolean,
  buildCompanion: CompanionBuilder = runViteBuild,
): RunResult {
  const distDir = path.join(root, 'dist');
  const recordsDir = path.join(root, RECORDS_DIR);
  const noticesPath = path.join(root, 'THIRD_PARTY_NOTICES.md');
  const overridesPath = path.join(root, 'scripts', 'third-party-notices.overrides.json');

  let generated: string;
  let companion: BuildOutput | undefined;
  try {
    const primary = readBuildInput(
      {
        distDir,
        licensesPath: path.join(recordsDir, LICENSES_FILE),
        modulesPath: path.join(recordsDir, SHIPPED_MODULES_FILE),
      },
      'dist',
    );
    const companionAnalytics = !primary.analytics;
    const companionLabel = companionAnalytics ? 'analytics build' : 'default build';
    companion = buildCompanion(root, companionAnalytics);
    const other = readBuildInput(companion, companionLabel);
    if (other.analytics !== companionAnalytics) {
      throw new Error(
        `Expected the ${companionLabel} to record analytics=${String(companionAnalytics)}, but got analytics=${String(other.analytics)}.`,
      );
    }
    const defaultInput = primary.analytics ? other.input : primary.input;
    const analyticsInput = primary.analytics ? primary.input : other.input;

    const source = fileSystemSource(root);
    const defaultInventory = collectInventory(defaultInput, source);
    const analyticsInventory = collectInventory(analyticsInput, source);
    const inventory = mergeAnalyticsInventory(defaultInventory, analyticsInventory);
    const overrides = parseOverrides(JSON.parse(readText(overridesPath)));
    generated = renderNotices(buildNotices(inventory, overrides));
  } catch (error) {
    return { exitCode: 1, message: error instanceof Error ? error.message : String(error) };
  } finally {
    companion?.cleanup?.();
  }

  if (check) {
    return checkNotices(existsSync(noticesPath) ? readText(noticesPath) : undefined, generated);
  }
  writeFileSync(noticesPath, generated);
  return { exitCode: 0, message: 'Wrote THIRD_PARTY_NOTICES.md.' };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const rootFlag = args.indexOf('--root');
  const root =
    rootFlag >= 0 && args[rootFlag + 1]
      ? path.resolve(args[rootFlag + 1] ?? '')
      : path.resolve(import.meta.dirname, '..');
  const result = run(root, args.includes('--check'));
  if (result.exitCode === 0) {
    console.log(`third-party-notices: ${result.message}`);
  } else {
    console.error(`third-party-notices: ${result.message}`);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) appendFileSync(summary, `### Third-party notices\n\n${result.message}\n`);
  }
  process.exit(result.exitCode);
}
