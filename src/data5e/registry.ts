/**
 * App-side registry singleton: hydrates from cached official files plus
 * enabled homebrew, rebuilds when either set changes, and can force packs
 * to be present first.
 */
import { onHomebrewChanged } from '@/db/changes';
import { dataCacheRepo } from '@/db/dataCacheRepo';
import { compareMergeOrder } from '@/db/homebrewOrder';
import { type HomebrewFile, type HomebrewFileMeta, homebrewRepo } from '@/db/homebrewRepo';
import { singleFlight } from '@/lib/singleFlight';
import { yieldToEventLoop } from '@/lib/yieldToEventLoop';
import { attachBuiltInRules, loadBuiltInRules } from './builtInRules';
import type { ContentScope } from './contentScope';
import { readContentScope } from './contentScopeSetting';
import { getLandedCount, getRevision, subscribeLanded } from './landing';
import {
  ensurePack,
  getActiveTag,
  noteRegistryBuildFailed,
  noteRegistryBuildStarting,
  noteRegistryBuilt,
  whenTagReady,
} from './loader';
import {
  ENTITY_TYPES,
  type EntityRegistry,
  mergeHomebrew,
  normalizeDatasetYielding,
} from './normalize';
import type { PackId } from './packs';
import { setDeviceOffFiles } from './registryView';
import type { PackLocal } from './rulePack';
import { setRulesBooks } from './rulesVersion';
import { setShownNames } from './shownNames';
import { setHomebrewSourceNames } from './sourceNames';

export { EntityRegistry } from './normalize';

let current: EntityRegistry | null = null;
let currentSignature = '';
/**
 * Bumped by every invalidation. A rebuild reads rows, which takes long enough
 * to matter, and publishing what it read regardless of what happened meanwhile
 * is how a repair loses: the rebuild starts before the repaired rows are
 * written, finishes after the invalidation, and installs the bodies it read at
 * the start under a signature that says they are current. Since a repair
 * changes no paths, that signature matches the next request exactly, so the
 * pre-repair registry is served from cache and the repair vanishes.
 */
let epoch = 0;

async function cachedFilesMap(tag: string): Promise<Map<string, unknown>> {
  const rows = await dataCacheRepo.filesByTag(tag);
  const map = new Map<string, unknown>();
  for (const row of rows) map.set(row.path, row.json);
  return map;
}

/**
 * Fingerprint of the data behind a registry: the data tag, the cached file
 * paths, and each enabled homebrew file's id AND content revision. Including
 * `rev` is what makes an editable-homebrew edit (same id, new content) change
 * the signature, so the registry rebuilds and the search index (keyed off
 * this) is not served stale. Including the tag does the same for an install:
 * releases share their file lists, so without it the session that installed
 * one kept serving the registry of the release it replaced, and never built
 * the one that confirms the install. The files switched off on the device are
 * kept beside the registry for the characters that turn one on (ADR-002, D3),
 * so they count too, after the rest, and only when there are any. So does the
 * content scope (`contentScope.ts`), when it is not all game data: a switch
 * shows other entries from the same files, so it builds another registry and
 * another search index. Pure so it can be unit-tested.
 */
export function computeRegistrySignature(
  tag: string,
  filePaths: Iterable<string>,
  brews: ReadonlyArray<{ id: string; rev?: number }>,
  off: ReadonlyArray<{ id: string; rev?: number }> = [],
  scope: ContentScope = 'full',
): string {
  const files = [...filePaths].sort().join(',');
  const list = (rows: typeof brews) =>
    rows
      .map((b) => `${b.id}@${b.rev ?? 0}`)
      .sort()
      .join(',');
  const offPart = off.length > 0 ? `|off:${list(off)}` : '';
  return `${tag}|${files}|hb:${list(brews)}${offPart}${scope === 'full' ? '' : `|scope:${scope}`}`;
}

/**
 * The files switched off on this device, oldest import first, with their
 * content: a character's own switch can turn one on for itself (ADR-002, D3),
 * so its view needs them, though the shared registry never merges them. `meta`
 * is what the signature is read from, as `readRegistry` reads it, so a row
 * whose content cannot be read does not rebuild the registry on every read.
 */
async function deviceOffFilesSafe(): Promise<{ meta: HomebrewFileMeta[]; files: HomebrewFile[] }> {
  const meta = (await homebrewRepo.listMetaSafe()).files.filter((f) => !f.enabled);
  const read = await Promise.all(
    meta.sort(compareMergeOrder).map((f) => homebrewRepo.getSafe(f.id)),
  );
  return { meta, files: read.flatMap((r) => (r.file?.enabled === false ? [r.file] : [])) };
}

/** Every book code the homebrew files declare in `_meta.sources`, titled or not. */
export function homebrewSourceCodes(brews: ReadonlyArray<{ json: unknown }>): Set<string> {
  const out = new Set<string>();
  for (const brew of brews) {
    if (typeof brew.json !== 'object' || brew.json === null) continue;
    const meta = (brew.json as { _meta?: unknown })._meta;
    const sources =
      typeof meta === 'object' && meta !== null
        ? (meta as { sources?: unknown }).sources
        : undefined;
    if (!Array.isArray(sources)) continue;
    for (const entry of sources) {
      const code =
        typeof entry === 'object' && entry !== null
          ? (entry as { json?: unknown }).json
          : undefined;
      if (typeof code === 'string' && code !== '') out.add(code);
    }
  }
  return out;
}

/**
 * Source code to the short name its file gives it (`_meta.sources[].abbreviation`:
 * a converted book's `VSoS`), every one a file declares that is not the code
 * again. Where files give one code different ones, the last file's, as with
 * titles: the registry lists the files switched on last. Whether a badge may
 * show it is {@link setHomebrewSourceNames}'s call.
 */
export function homebrewSourceAbbreviations(
  brews: ReadonlyArray<{ json: unknown }>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const brew of brews) {
    if (typeof brew.json !== 'object' || brew.json === null) continue;
    const meta = (brew.json as { _meta?: unknown })._meta;
    if (typeof meta !== 'object' || meta === null) continue;
    const sources = (meta as { sources?: unknown }).sources;
    if (!Array.isArray(sources)) continue;
    for (const entry of sources) {
      if (typeof entry !== 'object' || entry === null) continue;
      const { json: code, abbreviation } = entry as Record<string, unknown>;
      if (typeof code !== 'string' || code === '') continue;
      if (typeof abbreviation !== 'string') continue;
      const short = abbreviation.trim();
      if (short === '' || short.toLowerCase() === code.toLowerCase()) continue;
      out.set(code, short);
    }
  }
  return out;
}

/**
 * Source code to title for every enabled homebrew file, read from the
 * `_meta.sources` block a 5etools brew carries. Tolerant on purpose: an entry
 * with no title, or a `_meta` that got mangled somewhere, simply contributes
 * nothing and its code renders bare as it did before. A title identical to the
 * code is skipped too, since `abbreviation` is usually just the code again.
 */
export function homebrewSourceNames(
  brews: ReadonlyArray<{ json: unknown }>,
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const brew of brews) {
    if (typeof brew.json !== 'object' || brew.json === null) continue;
    const meta = (brew.json as { _meta?: unknown })._meta;
    if (typeof meta !== 'object' || meta === null) continue;
    const sources = (meta as { sources?: unknown }).sources;
    if (!Array.isArray(sources)) continue;
    for (const entry of sources) {
      if (typeof entry !== 'object' || entry === null) continue;
      const { json: code, full, abbreviation } = entry as Record<string, unknown>;
      if (typeof code !== 'string' || code === '') continue;
      const title =
        typeof full === 'string' && full !== ''
          ? full
          : typeof abbreviation === 'string' && abbreviation !== ''
            ? abbreviation
            : undefined;
      if (title !== undefined && title !== code) out.set(code, title);
    }
  }
  return out;
}

/**
 * Current registry over all cached files + enabled homebrew.
 *
 * The signature is computed from cached *paths* rather than rows, so answering
 * "is the registry still current?" costs an index scan. It used to load every
 * cached file to read one key off each, meaning every mount of a registry hook
 * deserialized the whole compendium before returning the object it already had
 * in memory. That was most of the delay before a page could paint.
 */
export async function getRegistry(): Promise<EntityRegistry> {
  // Taken before anything is read: every landing counted here has committed
  // its row, so the read below sees at least these files. See `builtThrough`
  // for why the smaller of the two is what this read can vouch for.
  const covers = Math.min(getLandedCount(), getRevision());
  beginRead();
  try {
    return await readRegistry();
  } finally {
    // A read that fails settles the landings it covered too: nothing is
    // catching up with them any more, and a page that keeps the registry it
    // had (`useRegistryState` does) reads again only on the next landing, a
    // phase change or a retry. Left up, the flag said "Loading" over that page
    // with nothing in flight. The cost: such a page now reads its older
    // registry as final, so a section whose file landed but could not be built
    // says it has nothing, as it would with no landing at all. Raised before
    // `endRead`, so the one announcement carries it.
    if (covers > builtThrough) builtThrough = covers;
    endRead();
  }
}

/**
 * Rebuilds in flight, keyed by the epoch they started in and the signature
 * they are building. Every mounted registry hook reads when the landings are
 * flushed, all at once, and each of them used to rebuild the same registry
 * from the same rows for itself: a dozen full reads and normalizations per
 * flush where one gives every caller the same answer. The epoch is part of the
 * key because an invalidation changes bodies without changing the signature,
 * and a read that started after it must not be handed one that started before.
 */
const rebuilds = new Map<string, Promise<EntityRegistry | undefined>>();

async function readRegistry(): Promise<EntityRegistry> {
  for (;;) {
    const startedAt = epoch;
    // The cache is read directly, not through `getFile`, so tag resolution (and
    // any rollback it decides on) has to be waited for here; reading before it
    // built whatever release the module happened to start on.
    await whenTagReady();
    // One tag for the whole read: the paths, the bodies and the build are all
    // of the same release even if an install or a rollback moves it meanwhile.
    const tag = getActiveTag();
    // Metadata only: whether the registry is current is told from ids and
    // revisions, and the content is read only for a build. The content scope
    // is read each time too, so a switch made anywhere, another tab included,
    // builds the registry it shows.
    const [paths, { files: brewMeta }, { scope }] = await Promise.all([
      dataCacheRepo.cachedPaths(tag),
      homebrewRepo.listMetaSafe(),
      readContentScope(),
    ]);
    const signature = computeRegistrySignature(
      tag,
      paths,
      brewMeta.filter((b) => b.enabled),
      brewMeta.filter((b) => !b.enabled),
      scope,
    );
    if (current !== null && signature === currentSignature) return current;
    const reg = await singleFlight(rebuilds, `${startedAt}|${signature}`, () =>
      rebuild({ startedAt, tag, paths, scope }),
    );
    // Undefined means the active tag moved under the build (a rollback, or an
    // install), so every caller that shared it reads again, from the top, each
    // on its own: the loop rather than a recursive call from inside the shared
    // build, which could otherwise end up waiting on itself.
    if (reg !== undefined) return reg;
  }
}

interface RebuildInput {
  startedAt: number;
  tag: string;
  paths: ReadonlySet<string>;
  /** The official entries this build shows, as the caller's check read it. */
  scope: ContentScope;
}

/**
 * Build the registry for one signature, or resolve undefined when the tag has
 * to be read again first.
 */
async function rebuild({
  startedAt,
  tag,
  paths,
  scope,
}: RebuildInput): Promise<EntityRegistry | undefined> {
  // A release on probation counts this build as started before it begins,
  // so one that never finishes is on record; one that has already used up
  // its starts goes back instead, and this builds the restored release.
  if (await noteRegistryBuildStarting(tag)) return undefined;
  // Only a real rebuild pays for the file bodies, the homebrew ones too.
  // `mergeHomebrew` reaches into `json` directly, so an unreadable row used to
  // throw out of here, and every view needs the compendium. The signature is
  // the one of what is read here: a file imported since the caller's check is
  // in this build, and the next check sees the registry current.
  const [files, { files: brews }, offRows, builtInRules] = await Promise.all([
    cachedFilesMap(tag),
    homebrewRepo.enabledSafe(),
    deviceOffFilesSafe(),
    loadBuiltInRules(),
  ]);
  // A file switched on between the two reads is merged, not kept aside too.
  const isOff = (f: { id: string }) => !brews.some((b) => b.id === f.id);
  const off = offRows.files.filter(isOff);
  const signature = computeRegistrySignature(tag, paths, brews, offRows.meta.filter(isOff), scope);
  // Before the registry is published, so the first render that can show a
  // brew's badge already has its title. A file switched off is named too, for
  // the characters that turn it on; the files switched on win a shared code.
  setHomebrewSourceNames(
    homebrewSourceNames([...off, ...brews]),
    homebrewSourceCodes([...off, ...brews]),
    homebrewSourceAbbreviations([...off, ...brews]),
  );
  let reg: EntityRegistry;
  try {
    // Waits between its steps, so the build is several short tasks. An
    // invalidation landing in one of those waits is the one a file read can
    // meet: the epoch check below discards it as the current registry.
    reg = await normalizeDatasetYielding(files, yieldToEventLoop, { scope });
  } catch (err) {
    // A release just installed that cannot even be built goes back to the
    // one it replaced, and the caller gets that release's registry instead of
    // an error. Only once: the rollback spends the record, so a build that
    // fails again under the restored release is reported as it stands. A
    // concurrent build that lost the race to roll back finds the tag already
    // moved and builds the restored release too.
    if ((await noteRegistryBuildFailed(tag)) || getActiveTag() !== tag) return undefined;
    throw err;
  }
  // Outside the rollback too: rules that did not load say nothing about the
  // release, and every sheet says they are missing (`ruleSetsFailed`).
  attachBuiltInRules(reg, builtInRules);
  // The official build is what an install is judged on, so this is where its
  // start finishes and the release is confirmed. Waiting for the publish
  // below let a homebrew file that broke the merge leave every start
  // unfinished, and roll a healthy release back two sessions later.
  await noteRegistryBuilt(tag, paths);
  // Outside the rollback above on purpose: a broken homebrew file says
  // nothing about the official release, and going back would not fix it.
  const brewMap = new Map<string, Record<string, unknown>>();
  const packs = new Map<string, PackLocal>();
  const changeFiles = new Set<string>();
  for (const b of brews) {
    brewMap.set(b.id, b.json);
    // A pack's Apply to is on its row, not in the file (ADR-002, D4).
    if (b.pack !== undefined) packs.set(b.id, b.pack);
    // The changes role is the row's, set by the app on a file the player owns
    // (`partitionHomebrewRows` keeps it on no other row): never read from a file.
    if (b.role === 'changes') changeFiles.add(b.id);
  }
  mergeHomebrew(reg, brewMap, packs, changeFiles);
  setDeviceOffFiles(reg, off);
  // Only if nothing invalidated the registry while this was reading. The
  // caller still gets what was built, which is the best answer available to
  // it; what it must not do is leave that answer behind as the current one.
  if (startedAt === epoch) {
    current = reg;
    currentSignature = signature;
    // With the publish, so the first render holding this registry already labels
    // its books, and a stale build finishing last cannot relabel them. So with
    // the names rules text shows a renamed entry's tags under.
    setRulesBooks(reg.rulesBooks);
    setShownNames(reg, ENTITY_TYPES);
  }
  return reg;
}

/**
 * Whether the registry is behind the cache, and who to tell when that changes.
 *
 * This lives here rather than in each `useRegistryState` because it is a
 * property of the registry, not of any one component. Every consumer used to
 * hold its own copy as React state, which meant two extra renders of every
 * page reading the registry for each of the hundreds of files a background
 * drain lands, in components that never looked at the value. Published once,
 * only the pages that ask to hear about it pay for it.
 */
let readsInFlight = 0;
const readListeners = new Set<() => void>();

/**
 * The landing count every consumer's registry is known to include: the
 * highest count captured at the start of a read that completed and was
 * returned to its caller, published or not.
 *
 * Landings are flushed to consumers in batches (see `landing.ts`), which opens
 * a window where a file is on disk and no read has started for it. Without
 * this the flag reads false across that window, over a registry that does not
 * have the file, and the library says "Nothing here yet" about a section that
 * just arrived.
 *
 * A read can vouch only for what it saw AND what every other consumer has been
 * told to read: the smaller of the landed count and the revision. A page
 * mounting between a landing and its flush reads the new file, but the pages
 * already mounted will not read again until the flush, and they are still
 * showing the registry without it. Counting that read as covering the landing
 * dropped the flag over them.
 */
let builtThrough = 0;

/** The value the listeners were last told about. */
let lastAnnounced = false;

/**
 * Tell the listeners, but only when the flag itself moved.
 *
 * Each one is isolated because the count is raised before this runs and
 * released after the caller has its release function: a subscriber throwing
 * its way out of here would strand `readsInFlight` above zero with nothing
 * left to lower it, leaving the library reporting a download in progress for
 * the rest of the session over a registry that finished long ago, and would
 * take the subscribers behind it down with it.
 *
 * Reported rather than swallowed. A stranded counter at least shows a
 * symptom; a subscriber that fails in silence gives nobody anything to go on.
 * The app has no error reporting to hand it to, and rethrowing out of band
 * would surface as an unhandled error with no stack pointing here, so the
 * console is the honest place for it.
 */
function announceRefreshing(): void {
  const now = isRegistryRefreshing();
  if (now === lastAnnounced) return;
  lastAnnounced = now;
  for (const fn of [...readListeners]) {
    try {
      fn();
    } catch (err) {
      console.error('a registry refresh subscriber threw', err);
    }
  }
}

function beginRead(): void {
  readsInFlight++;
  announceRefreshing();
}

function endRead(): void {
  readsInFlight--;
  announceRefreshing();
}

// A landing raises the flag the moment the row is written, not when the flush
// gets round to it; the reads that follow the flush bring it back down. Told
// only when the flag moves, so a drain landing hundreds of files costs the
// pages listening one render, not one per file.
subscribeLanded(announceRefreshing);

/**
 * True while the registry is catching up with the files on disk: a read is
 * running, or a file has landed that not every consumer has read yet. A page
 * that reads "nothing here" out of the registry during this window is reading
 * a stale answer, not a final one.
 */
export function isRegistryRefreshing(): boolean {
  return readsInFlight > 0 || builtThrough < getLandedCount();
}

/**
 * Hold the flag up across work this module cannot see the end of, and release
 * it with the returned function (idempotent, so a cleanup path can call it
 * without checking).
 *
 * `useRegistryState` needs this because the flag has to stay up until the
 * registry it read has been *applied*, not until the read settled. `endRead`
 * runs in `getRegistry`'s `finally`, which is a microtask before the awaiting
 * caller's `setRegistry`, so a consumer bracketing only the read commits a
 * frame reporting nothing in flight while still holding the previous
 * registry. That frame is the exact false answer this flag exists to prevent:
 * the library renders "Nothing here yet" over a section whose files have
 * already landed.
 */
export function holdRegistryRefreshing(): () => void {
  beginRead();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    endRead();
  };
}

/** Subscribe to {@link isRegistryRefreshing} changes. Returns the unsubscribe. */
export function subscribeRegistryRefreshing(fn: () => void): () => void {
  readListeners.add(fn);
  return () => {
    readListeners.delete(fn);
  };
}

/** Ensure the given packs are downloaded, then return a registry containing them. */
export async function ensureRegistry(packs: PackId[]): Promise<EntityRegistry> {
  await Promise.all(packs.map((p) => ensurePack(p)));
  return getRegistry();
}

/** Signature of the file set behind the current registry (search index key). */
export function registrySignature(): string {
  return currentSignature;
}

/**
 * Force a rebuild on next access. A homebrew write needs no call: the repos
 * announce each one once committed, and the registry invalidates itself on
 * that (below). What is left calling it is the data layer and its edges: a
 * repair, a release installed, and tests.
 */
export function invalidateRegistry(): void {
  currentSignature = '';
  epoch++;
}

// Every committed homebrew write, wherever it came from: an add, a removal,
// a switch, an edit, a pack's Apply to, a restore. Some leave the signature as
// it was (a restore can bring a file under an id and revision this device has
// already, with other content), so a write invalidates rather than waiting for
// the signature to move.
onHomebrewChanged(invalidateRegistry);
