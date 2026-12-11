/**
 * What a Play tap and a registry rebuild cost, on the pinned game data
 * (`bun run bench`). Out of the unit tests, coverage and CI on purpose: it
 * measures, it asserts nothing.
 *
 * The game data is never in the repo. Point `BENCH_RELEASE` at a release file
 * (a JSON object of data path to file body, the format `scripts/rules-diff.ts`
 * caches), or leave it unset to fetch the pinned release as `data:audit` does.
 * With neither available every benchmark here skips and says why.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, describe, test } from 'vitest';
import { withBuiltInRules } from '../src/data5e/builtInRules';
import { DATA_TAG } from '../src/data5e/config';
import { engineContextFor } from '../src/data5e/engineAdapter';
import { type EntityRegistry, normalizeDataset } from '../src/data5e/normalize';
import { deriveSheet } from '../src/engine/derive';
import type { CharacterDoc, EngineContext } from '../src/engine/types';
import { deriveInputKey, deriveSheets } from '../src/features/sheet/useCharacterSheet';
import { createCharacterSessionStore } from '../src/stores/characterSession';
import { benchCharacters } from '../tests-fixtures/benchCharacters';
import { fetchRelease } from './data-release';

/** The pinned release's files, or why there are none. */
async function releaseFiles(): Promise<{ files: Map<string, unknown> } | { why: string }> {
  const file = process.env.BENCH_RELEASE;
  if (file !== undefined && file !== '') {
    if (!existsSync(file)) return { why: `BENCH_RELEASE points at ${file}, which is not there` };
    const body = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    return { files: new Map(Object.entries(body)) };
  }
  try {
    return { files: (await fetchRelease(DATA_TAG)).files };
  } catch (err) {
    return {
      why: `the pinned release ${DATA_TAG} could not be fetched (${String(err)}); set BENCH_RELEASE to a release file`,
    };
  }
}

/** What `bench().run()` resolves to, as far as the summary line reads it. */
interface Measured {
  name: string;
  latency: { p50: number; p75: number; p99: number; mean: number };
}

/**
 * Print the median beside the p75 and p99, which the reporter's table leaves
 * out (it shows the mean and the tail, not the median), in ms.
 */
function summarize(result: unknown): void {
  const { name, latency } = result as Measured;
  const ms = (n: number) => n.toFixed(3);
  console.info(
    `bench ${name}: p50 ${ms(latency.p50)} ms, p75 ${ms(latency.p75)} ms, p99 ${ms(latency.p99)} ms, mean ${ms(latency.mean)} ms`,
  );
}

interface World {
  files: Map<string, unknown>;
  registry: EntityRegistry;
  context: EngineContext;
  caster: CharacterDoc;
  martial: CharacterDoc;
}

async function makeWorld(): Promise<World | { why: string }> {
  const got = await releaseFiles();
  if ('why' in got) return got;
  // The first call, before the engine has warmed up: nearer a page's boot.
  const started = performance.now();
  const registry = normalizeDataset(got.files);
  console.info(`bench first normalizeDataset: ${(performance.now() - started).toFixed(1)} ms`);
  await withBuiltInRules(registry);
  const context = engineContextFor(registry, {});
  const { caster, martial } = benchCharacters(registry, context, DATA_TAG);
  return { files: got.files, registry, context, caster, martial };
}

const world = await makeWorld();
if (!('why' in world)) {
  const summary = (doc: CharacterDoc) => {
    const sheet = deriveSheet(doc, world.context);
    const block = sheet.spellcasting[0];
    return `${doc.name}: AC ${sheet.ac.value}, HP ${sheet.maxHp.value}, ${doc.play.activeEffects?.length ?? 0} effects, ${doc.play.conditions.length} conditions, ${block === undefined ? 'no spells' : `${doc.spellcasting[block.classUid]?.prepared.length ?? 0} prepared, slots ${block.slots.join('/')}`}, ${sheet.pending.length} open picks, ${sheet.attacks.length} attacks`;
  };
  console.info(`bench characters: ${summary(world.caster)}; ${summary(world.martial)}`);
}
const skipped = 'why' in world ? world.why : undefined;
if (skipped !== undefined) console.warn(`bench skipped: ${skipped}`);

/** About 64 KB, the cap on an inline portrait (`lib/avatar.ts`). */
const AVATAR = `data:image/jpeg;base64,${'A'.repeat(63_900)}`;

/** The app's table rules, one object for the run, as Settings keeps one until a choice changes. */
const RULES = {};

/** A session store over fakes, loaded with `doc`; its saves never fire in a run. */
async function sessionWith(doc: CharacterDoc) {
  const store = createCharacterSessionStore({
    characters: {
      getWithRevision: async () => ({ doc: structuredClone(doc), revision: undefined }),
      save: async () => ({ status: 'saved', revision: undefined }),
    },
    history: { record: async () => undefined },
    debounceMs: 3_600_000,
  });
  await store.getState().load(doc.id);
  return store;
}

describe.skipIf(skipped !== undefined)('deriveSheet', () => {
  const w = world as World;
  test('caster, level 11, concentration, a buff and a condition', async ({ bench }) => {
    summarize(await bench('deriveSheet caster', () => deriveSheet(w.caster, w.context)).run());
  });
  test('martial, level 11, a buff and a condition', async ({ bench }) => {
    summarize(await bench('deriveSheet martial', () => deriveSheet(w.martial, w.context)).run());
  });
  test('caster build alone (active: false), what a tap with an effect in play may add', async ({
    bench,
  }) => {
    summarize(
      await bench('deriveSheet caster, build alone', () =>
        deriveSheet(w.caster, w.context, { active: false }),
      ).run(),
    );
  });
});

describe.skipIf(skipped !== undefined)('one Play tap, without React', () => {
  const w = world as World;
  const stores: Array<{ getState: () => { close: () => Promise<void> } }> = [];
  afterAll(async () => {
    for (const s of stores) await s.getState().close();
  });

  /**
   * The session's `update`, then what `useCharacterSheet` works out after it
   * (`deriveSheets`), given what it kept from the tap before: for a tap that
   * only spends a counter, the derive key alone.
   */
  const tap = async (
    bench: (name: string, fn: () => unknown) => { run: () => Promise<unknown> },
    name: string,
    doc: CharacterDoc,
    change: (d: CharacterDoc) => void,
  ) => {
    const store = await sessionWith(doc);
    stores.push(store);
    const { update } = store.getState();
    let kept = deriveSheets(doc, w.registry, RULES, null);
    summarize(
      await bench(name, () => {
        update(change);
        kept = deriveSheets(store.getState().doc as CharacterDoc, w.registry, RULES, kept);
        return kept;
      }).run(),
    );
  };
  const spendSlot = (d: CharacterDoc) => {
    d.play.slotsSpent = [((d.play.slotsSpent[0] ?? 0) + 1) % 4, 1, 0];
  };
  const spendPip = (d: CharacterDoc) => {
    d.play.resources = [{ key: 'second-wind', used: ((d.play.resources[0]?.used ?? 0) + 1) % 2 }];
  };
  // A change the sheet reads, so both sheets are derived again.
  const takeDamage = (d: CharacterDoc) => {
    d.play.currentHp = d.play.currentHp % 2 === 0 ? d.play.currentHp - 1 : d.play.currentHp + 1;
  };

  test('caster spends a spell slot', ({ bench }) =>
    tap(bench, 'tap caster, slot', w.caster, spendSlot));
  test('martial spends a pip', ({ bench }) => tap(bench, 'tap martial, pip', w.martial, spendPip));
  test('caster spends a slot, 64 KB avatar on the doc', ({ bench }) =>
    tap(bench, 'tap caster, slot, avatar', { ...w.caster, avatar: AVATAR }, spendSlot));
  test('martial spends a pip, 64 KB avatar on the doc', ({ bench }) =>
    tap(bench, 'tap martial, pip, avatar', { ...w.martial, avatar: AVATAR }, spendPip));
  test('caster takes a point of damage, which the sheet reads', ({ bench }) =>
    tap(bench, 'tap caster, damage', w.caster, takeDamage));
  test('the derive key alone, caster', async ({ bench }) => {
    summarize(await bench('derive key caster', () => deriveInputKey(w.caster)).run());
  });
  test('the derive key alone, martial', async ({ bench }) => {
    summarize(await bench('derive key martial', () => deriveInputKey(w.martial)).run());
  });
  test('the update alone (the clones), caster with avatar', async ({ bench }) => {
    const store = await sessionWith({ ...w.caster, avatar: AVATAR });
    stores.push(store);
    const { update } = store.getState();
    summarize(await bench('update only, avatar', () => update(spendSlot)).run());
  });
  test('the update alone (the clones), caster without avatar', async ({ bench }) => {
    const store = await sessionWith(w.caster);
    stores.push(store);
    const { update } = store.getState();
    summarize(await bench('update only', () => update(spendSlot)).run());
  });
});

describe.skipIf(skipped !== undefined)('registry rebuild', () => {
  test('normalizeDataset over the pinned release', async ({ bench }) => {
    const { files } = world as World;
    // Slow enough that the default 1 s window would take under ten samples.
    summarize(
      await bench('normalizeDataset', () => normalizeDataset(files)).run({
        time: 0,
        iterations: 12,
        warmupTime: 0,
        warmupIterations: 2,
      }),
    );
  });
});
