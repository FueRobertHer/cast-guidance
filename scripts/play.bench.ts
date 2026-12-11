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
import type { Entity } from '../src/data5e/copyMod';
import { engineContextFor } from '../src/data5e/engineAdapter';
import { type EntityRegistry, normalizeDataset } from '../src/data5e/normalize';
import { hasHomebrewCondition } from '../src/engine/conditions';
import { deriveSheet } from '../src/engine/derive';
import { spellFitsQuery } from '../src/engine/spellQuery';
import {
  type ActiveEffect,
  type CharacterDoc,
  type ChoicePrompt,
  type EngineContext,
  type EntityRef,
  newCharacterDoc,
} from '../src/engine/types';
import { PLAY_NOT_DERIVED } from '../src/features/sheet/useCharacterSheet';
import { createCharacterSessionStore } from '../src/stores/characterSession';
import { fetchRelease } from './data-release';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const refOf = (e: Entity): EntityRef => ({ name: str(e.name), source: str(e.source) });
const uidOf = (r: EntityRef) => `${r.name}|${r.source}`;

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

/** A build with every open prompt answered by its first usable options. */
function settle(doc: CharacterDoc, ctx: EngineContext, spellsFor: (p: ChoicePrompt) => string[]) {
  let sheet = deriveSheet(doc, ctx);
  for (let round = 0; round < 6; round++) {
    let changed = false;
    for (const p of sheet.pending) {
      if (doc.choices[p.id] !== undefined) continue;
      const usable = p.options.filter((o) => o.disabled === undefined);
      const pool =
        p.options.length > 0
          ? (usable.length > 0 ? usable : p.options).map((o) => o.id)
          : spellsFor(p);
      if (pool.length === 0) continue;
      doc.choices[p.id] = pool.slice(0, Math.max(1, Math.min(p.count, pool.length)));
      changed = true;
    }
    if (!changed) break;
    sheet = deriveSheet(doc, ctx);
  }
  return sheet;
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

/** A level 11 character of one class, answered, with abilities and gear for the role. */
function build(
  registry: EntityRegistry,
  context: EngineContext,
  spellsFor: (p: ChoicePrompt) => string[],
  className: string,
  abilities: CharacterDoc['abilities']['base'],
  gear: string[],
): CharacterDoc {
  const classes = registry.byType('class');
  const cls =
    classes.find((c) => str(c.name) === className && str(c.source) === 'XPHB') ??
    classes.find((c) => str(c.name) === className);
  if (cls === undefined) throw new Error(`no ${className} class in the release`);
  const ref = refOf(cls);
  const subclass = registry
    .byType('subclass')
    .find((s) => str(s.className) === ref.name && str(s.classSource) === ref.source);
  const doc = newCharacterDoc(`bench-${className}`, `Bench ${className}`, DATA_TAG);
  doc.rulesVersion = ref.source === 'XPHB' ? '2024' : '2014';
  doc.abilities = { method: 'manual', base: abilities };
  doc.classes = [
    { ref, ...(subclass === undefined ? {} : { subclass: refOf(subclass) }), levels: 11, hp: [] },
  ];
  settle(doc, context, spellsFor);
  doc.equipment = gear.flatMap((name, i) => {
    const item = registry
      .byType('baseitem')
      .find((e) => str(e.name) === name && str(e.source) === 'XPHB');
    if (item === undefined) throw new Error(`no ${name} in the release`);
    return [{ id: `g${i}`, ref: refOf(item), qty: 1, equipped: true, attuned: false }];
  });
  doc.play.hpInitialized = true;
  return doc;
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
  const spells = registry.byType('spell');
  const spellsFor = (p: ChoicePrompt): string[] =>
    p.spellQuery === undefined
      ? []
      : spells
          .filter((s) => spellFitsQuery(s, p.spellQuery as never))
          .map((s) => uidOf(refOf(s)))
          .sort();

  const caster = build(
    registry,
    context,
    spellsFor,
    'Wizard',
    { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 },
    ['Quarterstaff', 'Dagger'],
  );
  // Fill the spell list the way a played caster has it: every class spell up to
  // the slots the sheet offers, prepared as far as the sheet allows.
  const block = deriveSheet(caster, context).spellcasting[0];
  if (block === undefined) throw new Error('the bench caster has no spellcasting');
  const byName = spells
    .filter((s) => str(s.source) === 'XPHB' && typeof s.level === 'number' && s.level <= 6)
    .sort((x, y) => str(x.name).localeCompare(str(y.name)));
  const cantrips = byName.filter((s) => s.level === 0).slice(0, block.cantripsKnown ?? 4);
  const leveled = byName.filter((s) => s.level !== 0).slice(0, block.preparedMax ?? 14);
  caster.spellcasting[block.classUid] = {
    known: [...cantrips, ...leveled].map(refOf),
    prepared: leveled.map(refOf),
  };
  // Concentration on a spell, a buff in play, and a condition.
  const effects: ActiveEffect[] = [
    {
      id: 'bench-bless',
      name: 'Bless',
      parts: [{ kind: 'rollDie', dice: '1d4', on: { rolls: ['attack', 'save'] } }],
      lasts: { minutes: 1, concentration: true },
      mine: true,
    },
    {
      id: 'bench-shield-of-faith',
      name: 'Shield of Faith',
      parts: [{ kind: 'acBonus', amount: 2 }],
      lasts: { minutes: 10, concentration: true },
    },
  ];
  caster.play.activeEffects = effects;
  caster.play.concentratingOn = { label: 'Bless' };
  caster.play.conditions = [{ id: 'Frightened' }];
  caster.play.slotsSpent = [1, 1, 0];

  const martial = build(
    registry,
    context,
    spellsFor,
    'Fighter',
    { str: 18, dex: 12, con: 16, int: 8, wis: 12, cha: 10 },
    ['Chain Mail', 'Shield', 'Longsword', 'Longbow'],
  );
  martial.play.activeEffects = [effects[0] as ActiveEffect];
  martial.play.conditions = [{ id: 'Poisoned' }];
  martial.play.resources = [{ key: 'second-wind', used: 1 }];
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

/** `buildKey` in `useCharacterSheet.ts`: what the build alone is keyed on. */
function buildKey(doc: CharacterDoc): string {
  const { activeEffects: _inPlay, ...play } = doc.play;
  for (const field of PLAY_NOT_DERIVED) delete play[field];
  return JSON.stringify({ ...doc, updatedAt: undefined, play });
}

/**
 * The derive `useCharacterSheet` runs after a tap: the main sheet, and with an
 * effect or a homebrew condition in play, the build key (a `JSON.stringify` of
 * the whole doc). The build alone is not derived again, since a tap that only
 * spends a counter leaves its key as it was.
 */
function derivePerTap(doc: CharacterDoc, context: EngineContext) {
  const sheet = deriveSheet(doc, context);
  const inPlay =
    (doc.play.activeEffects ?? []).length > 0 || hasHomebrewCondition(doc.play.conditions);
  return inPlay ? { sheet, key: buildKey(doc) } : { sheet, key: '' };
}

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

  const tap = async (
    bench: (name: string, fn: () => unknown) => { run: () => Promise<unknown> },
    name: string,
    doc: CharacterDoc,
    spend: (d: CharacterDoc) => void,
  ) => {
    const store = await sessionWith(doc);
    stores.push(store);
    const { update } = store.getState();
    summarize(
      await bench(name, () => {
        update(spend);
        const state = store.getState();
        return derivePerTap(state.doc as CharacterDoc, w.context);
      }).run(),
    );
  };
  const spendSlot = (d: CharacterDoc) => {
    d.play.slotsSpent = [((d.play.slotsSpent[0] ?? 0) + 1) % 4, 1, 0];
  };
  const spendPip = (d: CharacterDoc) => {
    d.play.resources = [{ key: 'second-wind', used: ((d.play.resources[0]?.used ?? 0) + 1) % 2 }];
  };

  test('caster spends a spell slot', ({ bench }) =>
    tap(bench, 'tap caster, slot', w.caster, spendSlot));
  test('martial spends a pip', ({ bench }) => tap(bench, 'tap martial, pip', w.martial, spendPip));
  test('caster spends a slot, 64 KB avatar on the doc', ({ bench }) =>
    tap(bench, 'tap caster, slot, avatar', { ...w.caster, avatar: AVATAR }, spendSlot));
  test('martial spends a pip, 64 KB avatar on the doc', ({ bench }) =>
    tap(bench, 'tap martial, pip, avatar', { ...w.martial, avatar: AVATAR }, spendPip));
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
