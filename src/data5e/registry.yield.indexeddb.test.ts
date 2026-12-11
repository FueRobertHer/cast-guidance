import 'fake-indexeddb/auto';
// The registry rebuild waits between the steps of normalization, which opens
// await points inside a build. What an invalidation, a second build or a throw
// meets there must be what it meets while the rebuild reads its files.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dataCacheRepo } from '@/db/dataCacheRepo';
import { db } from '@/db/db';

const { gate, failed, boom } = vi.hoisted(() => ({
  // Each yield asks this first; a test sets it to hold a build at a yield.
  gate: { hold: null as null | (() => Promise<void>), reached: (): void => undefined },
  failed: { calls: [] as string[] },
  boom: { on: false },
}));

vi.mock('@/lib/yieldToEventLoop', () => ({
  yieldToEventLoop: async () => {
    gate.reached();
    await gate.hold?.();
  },
}));

vi.mock('./loader', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./loader')>();
  return {
    ...actual,
    noteRegistryBuildFailed: (tag: string) => {
      failed.calls.push(tag);
      return actual.noteRegistryBuildFailed(tag);
    },
  };
});

// A throw in a step after the first yield, which is what a later step of a
// real build would do.
vi.mock('./normalize', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./normalize')>();
  return {
    ...actual,
    normalizeDatasetYielding: async (
      files: ReadonlyMap<string, unknown>,
      yieldNow: () => Promise<void>,
    ) => {
      if (!boom.on) return actual.normalizeDatasetYielding(files, yieldNow);
      await yieldNow();
      throw new Error('a later step failed');
    },
  };
});

import { DATA_TAG } from './config';
import { getActiveTag } from './loader';
import { getRegistry, invalidateRegistry, registrySignature } from './registry';

const putDataFile = (path: string, json: unknown) =>
  dataCacheRepo.putFile({
    key: dataCacheRepo.key(getActiveTag(), path),
    tag: getActiveTag(),
    path,
    pack: 'essentials',
    json,
    bytes: 0,
    fetchedAt: 1,
  });

/** A gate that holds every yield until `open` is called, and says when one is held. */
function closedGate() {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const held = new Promise<void>((resolve) => {
    gate.reached = resolve;
  });
  gate.hold = () => opened;
  return { open, held };
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put({ key: 'dataTag', value: DATA_TAG });
  gate.hold = null;
  gate.reached = () => undefined;
  failed.calls.length = 0;
  boom.on = false;
  invalidateRegistry();
});

describe('a registry rebuild that yields between steps', () => {
  it('does not publish what it built when an invalidation lands during a yield', async () => {
    await putDataFile('races.json', { race: [{ name: 'Old', source: 'PHB' }] });
    const { open, held } = closedGate();

    const building = getRegistry();
    await held;
    await putDataFile('races.json', { race: [{ name: 'New', source: 'PHB' }] });
    invalidateRegistry();
    open();
    // The caller still gets what was built, as when the file reads are overtaken.
    const stale = await building;
    expect(stale.get('race', 'Old')).toBeDefined();
    // It was not left behind as the current one.
    expect(registrySignature()).toBe('');

    gate.hold = null;
    const after = await getRegistry();
    expect(after.get('race', 'New')).toBeDefined();
    expect(after.get('race', 'Old')).toBeUndefined();
  });

  it('keeps the newer of two overlapping builds when the older finishes last', async () => {
    await putDataFile('races.json', { race: [{ name: 'Old', source: 'PHB' }] });
    const { open, held } = closedGate();
    const older = getRegistry();
    await held;

    await putDataFile('races.json', { race: [{ name: 'New', source: 'PHB' }] });
    invalidateRegistry();
    gate.hold = null; // the second build is not held
    const newer = await getRegistry();
    expect(newer.get('race', 'New')).toBeDefined();
    const signature = registrySignature();
    expect(signature).not.toBe('');

    open();
    const olderReg = await older;
    expect(olderReg.get('race', 'Old')).toBeDefined();
    // Still the newer build's registry and signature.
    expect(registrySignature()).toBe(signature);
    expect(await getRegistry()).toBe(newer);
  });

  it('reaches the rollback path when a later step throws, and builds again after', async () => {
    await putDataFile('races.json', { race: [{ name: 'Elf', source: 'PHB' }] });
    boom.on = true;
    await expect(getRegistry()).rejects.toThrow('a later step failed');
    expect(failed.calls).toEqual([getActiveTag()]);
    expect(registrySignature()).toBe('');

    boom.on = false;
    expect((await getRegistry()).get('race', 'Elf')).toBeDefined();
  });
});
