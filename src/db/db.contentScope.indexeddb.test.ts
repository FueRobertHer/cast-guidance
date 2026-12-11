// The version 7 upgrade: the free rules are the default, and a device that
// already held the game data keeps all of it until its player answers. Real
// Dexie over fake-indexeddb, opened from a database as version 6 left it.
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONTENT_SCOPE_KEY,
  readContentScope,
  writeContentScope,
} from '@/data5e/contentScopeSetting';
import { dbLifecycleStore } from '@/stores/dbLifecycle';
import { db } from './db';

/** The schema as version 6 left it. */
const V6 = {
  dataFiles: 'key, tag, pack, bytes',
  dataMeta: 'id',
  characters: 'id, name, updatedAt',
  homebrewFiles: 'id, enabled, addedAt',
  homebrewJson: 'id',
  searchIndexes: 'key',
  settings: 'key',
  rollLog: 'id, at, charId',
  characterHistory: 'id, charId, at, [charId+at]',
};

/** A database as version 6 left it, holding these settings, then opened by this version. */
async function upgradeFrom(settings: ReadonlyArray<{ key: string; value: unknown }>) {
  db.close();
  await Dexie.delete('cast-guidance');
  const old = new Dexie('cast-guidance');
  old.version(6).stores(V6);
  await old.table('settings').bulkPut([...settings]);
  old.close();
  await db.open();
}

afterEach(async () => {
  await db.settings.clear();
});

describe('the version 7 upgrade', () => {
  it('keeps all game data on a device that holds it, with the choice still to make', async () => {
    await upgradeFrom([{ key: 'dataTag', value: 'v2.42.0' }]);
    expect((await db.settings.get(CONTENT_SCOPE_KEY))?.value).toEqual({
      scope: 'full',
      pending: true,
    });
    expect(await readContentScope()).toEqual({ scope: 'full', pending: true });
    // Either answer is the player's choice, and the question goes.
    await writeContentScope('srd', new Date('2026-12-11T10:00:00.000Z'));
    expect(await readContentScope()).toEqual({
      scope: 'srd',
      chosenAt: '2026-12-11T10:00:00.000Z',
    });
  });

  it('leaves a device that never chose a release to the free rules', async () => {
    await upgradeFrom([{ key: 'theme', value: 'dark' }]);
    expect(await db.settings.get(CONTENT_SCOPE_KEY)).toBeUndefined();
    expect(await readContentScope()).toEqual({ scope: 'srd' });
  });

  it.each([
    ['the free rules', { scope: 'srd', chosenAt: '2026-12-10T09:00:00.000Z' }],
    ['all game data', { scope: 'full', chosenAt: '2026-12-10T09:00:00.000Z' }],
  ])('keeps %s, chosen before it, as chosen', async (_, chosen) => {
    await upgradeFrom([
      { key: 'dataTag', value: 'v2.42.0' },
      { key: CONTENT_SCOPE_KEY, value: chosen },
    ]);
    expect((await db.settings.get(CONTENT_SCOPE_KEY))?.value).toEqual(chosen);
  });

  it('asks over a stored value it cannot read as a choice', async () => {
    await upgradeFrom([
      { key: 'dataTag', value: 'v2.42.0' },
      { key: CONTENT_SCOPE_KEY, value: 'full' },
    ]);
    expect(await readContentScope()).toEqual({ scope: 'full', pending: true });
  });

  it('never runs on a database it creates, so a fresh install reads the free rules', async () => {
    db.close();
    await Dexie.delete('cast-guidance');
    // A first launch: this tab has never opened the database, so creating it
    // is no sign of a reset in another tab (`db/lifecycle.ts`).
    dbLifecycleStore.setState({ state: 'open', instanceId: undefined });
    await db.open();
    await db.settings.put({ key: 'dataTag', value: 'v2.42.0' });
    expect(await db.settings.get(CONTENT_SCOPE_KEY)).toBeUndefined();
    expect(await readContentScope()).toEqual({ scope: 'srd' });
  });
});
