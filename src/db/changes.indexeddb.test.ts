// Every write to the stored homebrew rebuilds the registry with no call from
// whoever made it: each repo announces its writes once committed
// (`changes.ts`), and the registry invalidates itself on that. One test per
// write method, then the cases that make it more than a convenience: a write
// inside a caller's own transaction, one rolled back, and one that leaves the
// registry's signature as it was. Real repositories and the real registry
// over fake-indexeddb.
import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_TAG } from '@/data5e/config';
import type { EntityRegistry } from '@/data5e/normalize';
import { getRegistry, invalidateRegistry, registrySignature } from '@/data5e/registry';
import { RULE_PACK_TYPE } from '@/engine/castGuidance';
import { newCharacterDoc } from '@/engine/types';
import { CHARACTER_EXPORT_FORMAT } from '@/lib/guards';
import { BACKUP_FORMAT, parseFullBackup, restoreFullBackup } from './backup';
import { onHomebrewChanged } from './changes';
import { characterRepo } from './characterRepo';
import { db, type HomebrewFileRow } from './db';
import { buildHomebrewRow, homebrewRepo, landHomebrewRow, putHomebrewRow } from './homebrewRepo';

type Json = Record<string, unknown>;

/** A file of one book, `source`, holding a spell per `[name, level]`. */
const brew = (source: string, spells: ReadonlyArray<readonly [string, number]>): Json => ({
  _meta: { sources: [{ json: source, abbreviation: source, full: `${source} Book` }] },
  spell: spells.map(([name, level]) => ({ name, source, level })),
});

const heard = vi.fn();
const stopHearing = onHomebrewChanged(heard);
afterAll(stopHearing);

/** A spell's level as the registry has it now, or undefined when it has none. */
const levelOf = async (name: string, source: string) =>
  (await getRegistry()).get('spell', name, source)?.level;

/**
 * Run `write` over a registry that is built and current, and check what
 * follows: one announcement, the registry invalidated by the time the write
 * resolves (nothing else was called), and a new registry on the next read,
 * which is returned.
 */
async function rebuildsAfter(write: () => Promise<unknown>): Promise<EntityRegistry> {
  const before = await getRegistry();
  expect(registrySignature()).not.toBe('');
  heard.mockClear();
  await write();
  expect(heard).toHaveBeenCalledOnce();
  expect(registrySignature()).toBe('');
  const after = await getRegistry();
  expect(after).not.toBe(before);
  return after;
}

/** A file stored as an import stores it, by content hash. */
async function stored(json: Json, fileName = 'brew.json'): Promise<HomebrewFileRow> {
  return homebrewRepo.importJson(json, fileName);
}

/** A collection the player owns, holding `spells` under `source`. */
async function owned(source: string, spells: ReadonlyArray<readonly [string, number]>) {
  const file = await homebrewRepo.createEditable(`${source} Book`, source);
  for (const [name, level] of spells) {
    await homebrewRepo.saveEntry('spell', { name, source, level }, { fileId: file.id });
  }
  return file;
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put({ key: 'dataTag', value: DATA_TAG });
  // The tables were emptied behind the repos' back, so this one is the test's.
  invalidateRegistry();
});

describe('a homebrew write rebuilds the registry, with no call from the caller', () => {
  it('homebrewRepo.commit and importJson', async () => {
    const row = await homebrewRepo.prepare(brew('HB', [['Zap', 1]]), 'zap.json');
    await rebuildsAfter(() => homebrewRepo.commit(row));
    expect(await levelOf('Zap', 'HB')).toBe(1);
    await rebuildsAfter(() => homebrewRepo.importJson(brew('HC', [['Zip', 2]]), 'zip.json'));
    expect(await levelOf('Zip', 'HC')).toBe(2);
  });

  it('homebrewRepo.commitBooks', async () => {
    const { books } = await homebrewRepo.prepareBooks(
      {
        _meta: {
          sources: [
            { json: 'FCA', full: 'Ember Codex' },
            { json: 'FCB', full: 'Frost Codex' },
          ],
          convertedFrom: { format: 'fc5-compendium', fileName: 'all.xml' },
        },
        spell: [
          { name: 'Ember Ward', source: 'FCA', level: 1 },
          { name: 'Frost Ward', source: 'FCB', level: 2 },
        ],
      },
      'all.xml',
    );
    await rebuildsAfter(() => homebrewRepo.commitBooks(books));
    expect(await levelOf('Ember Ward', 'FCA')).toBe(1);
    expect(await levelOf('Frost Ward', 'FCB')).toBe(2);
  });

  it('homebrewRepo.setEnabled and setEnabledMany', async () => {
    const zap = await stored(brew('HB', [['Zap', 1]]), 'zap.json');
    const zip = await stored(brew('HC', [['Zip', 2]]), 'zip.json');
    await rebuildsAfter(() => homebrewRepo.setEnabled(zap.id, false));
    expect(await levelOf('Zap', 'HB')).toBeUndefined();
    // Many files, one write, one announcement.
    await rebuildsAfter(() => homebrewRepo.setEnabledMany([zap.id, zip.id], false));
    expect(await levelOf('Zip', 'HC')).toBeUndefined();
    await rebuildsAfter(() => homebrewRepo.setEnabledMany([zap.id, zip.id], true));
    expect(await levelOf('Zap', 'HB')).toBe(1);
    expect(await levelOf('Zip', 'HC')).toBe(2);
  });

  it('homebrewRepo.setEnabledMany refuses the lot when one is gone, and announces nothing', async () => {
    const zap = await stored(brew('HB', [['Zap', 1]]), 'zap.json');
    const before = await getRegistry();
    heard.mockClear();
    await expect(homebrewRepo.setEnabledMany([zap.id, 'gone'], false)).rejects.toThrow(
      /no longer exists/,
    );
    expect(heard).not.toHaveBeenCalled();
    expect(await getRegistry()).toBe(before);
    expect(await levelOf('Zap', 'HB')).toBe(1);
  });

  it('homebrewRepo.setPackLocal', async () => {
    const pack = await stored(
      { _meta: { sources: [{ json: 'TBL', full: 'Our Table' }], castGuidance: { v: 1 } } },
      'table.json',
    );
    const after = await rebuildsAfter(() =>
      homebrewRepo.setPackLocal(pack.id, () => ({ appliesTo: { characters: ['osk'] } })),
    );
    expect(after.byType(RULE_PACK_TYPE).map((p) => p.appliesTo)).toEqual([{ characters: ['osk'] }]);
  });

  it('homebrewRepo.delete and deleteMany', async () => {
    const zap = await stored(brew('HB', [['Zap', 1]]), 'zap.json');
    const zip = await stored(brew('HC', [['Zip', 2]]), 'zip.json');
    const zop = await stored(brew('HD', [['Zop', 3]]), 'zop.json');
    await rebuildsAfter(() => homebrewRepo.delete(zap.id));
    expect(await levelOf('Zap', 'HB')).toBeUndefined();
    await rebuildsAfter(() => homebrewRepo.deleteMany([zip.id, zop.id]));
    expect(await levelOf('Zip', 'HC')).toBeUndefined();
    expect(await levelOf('Zop', 'HD')).toBeUndefined();
  });

  it('homebrewRepo.createEditable and saveEntry', async () => {
    let id = '';
    await rebuildsAfter(async () => {
      id = (await homebrewRepo.createEditable('Mine', 'MINE')).id;
    });
    await rebuildsAfter(() =>
      homebrewRepo.saveEntry(
        'spell',
        { name: 'Mine Bolt', source: 'MINE', level: 4 },
        { fileId: id },
      ),
    );
    expect(await levelOf('Mine Bolt', 'MINE')).toBe(4);
  });

  it('homebrewRepo.copyEditable', async () => {
    const original = await stored(brew('EMB', [['Ember Bolt', 1]]), 'embers.json');
    await rebuildsAfter(() => homebrewRepo.copyEditable(original.id));
    expect(await levelOf('Ember Bolt', 'EMB2')).toBe(1);
  });

  it('homebrewRepo.saveEditable', async () => {
    const mine = await owned('MINE', [['Mine Bolt', 1]]);
    await rebuildsAfter(() => homebrewRepo.saveEditable(mine.id, brew('MINE', [['Mine Bolt', 6]])));
    expect(await levelOf('Mine Bolt', 'MINE')).toBe(6);
  });

  it('homebrewRepo.renameEntry', async () => {
    const mine = await owned('MINE', [['Mine Bolt', 1]]);
    await rebuildsAfter(() =>
      homebrewRepo.renameEntry(
        mine.id,
        'spell',
        { name: 'Mine Bolt', source: 'MINE' },
        'Mine Lance',
      ),
    );
    expect(await levelOf('Mine Bolt', 'MINE')).toBeUndefined();
    expect(await levelOf('Mine Lance', 'MINE')).toBe(1);
  });

  it('homebrewRepo.moveEntries', async () => {
    const from = await owned('AAA', [['Moving Bolt', 2]]);
    const to = await owned('BBB', []);
    await rebuildsAfter(() =>
      homebrewRepo.moveEntries({
        from: from.id,
        to: to.id,
        entries: [{ type: 'spell', name: 'Moving Bolt', source: 'AAA' }],
      }),
    );
    expect(await levelOf('Moving Bolt', 'AAA')).toBeUndefined();
    expect(await levelOf('Moving Bolt', 'BBB')).toBe(2);
  });

  it('homebrewRepo.removeEntry', async () => {
    const mine = await owned('MINE', [['Mine Bolt', 1]]);
    await rebuildsAfter(() =>
      homebrewRepo.removeEntry(mine.id, 'spell', { name: 'Mine Bolt', source: 'MINE' }),
    );
    expect(await levelOf('Mine Bolt', 'MINE')).toBeUndefined();
  });

  it('homebrewRepo.removeEntries and restoreEntries', async () => {
    const mine = await owned('MINE', [
      ['Mine Bolt', 1],
      ['Mine Ward', 2],
    ]);
    let removed: Awaited<ReturnType<typeof homebrewRepo.removeEntries>> | undefined;
    await rebuildsAfter(async () => {
      removed = await homebrewRepo.removeEntries([
        { fileId: mine.id, type: 'spell', key: { name: 'Mine Bolt', source: 'MINE' } },
        { fileId: mine.id, type: 'spell', key: { name: 'Mine Ward', source: 'MINE' } },
      ]);
    });
    expect(await levelOf('Mine Ward', 'MINE')).toBeUndefined();
    await rebuildsAfter(() => homebrewRepo.restoreEntries(removed as NonNullable<typeof removed>));
    expect(await levelOf('Mine Bolt', 'MINE')).toBe(1);
    expect(await levelOf('Mine Ward', 'MINE')).toBe(2);
  });

  it('putHomebrewRow and landHomebrewRow, in the caller’s transaction', async () => {
    const row = await buildHomebrewRow(brew('HB', [['Zap', 1]]), 'zap.json');
    await rebuildsAfter(() =>
      db.transaction('rw', db.homebrewFiles, db.homebrewJson, () => putHomebrewRow(row)),
    );
    expect(await levelOf('Zap', 'HB')).toBe(1);
    const next = await buildHomebrewRow(brew('HB', [['Zap', 7]]), 'zap.json');
    await rebuildsAfter(() =>
      db.transaction('rw', db.homebrewFiles, db.homebrewJson, async () =>
        landHomebrewRow(next, (await homebrewRepo.listMetaSafe()).files),
      ),
    );
    expect(await levelOf('Zap', 'HB')).toBe(7);
  });

  it('characterRepo.importFromText, for the files a character brings', async () => {
    const character = newCharacterDoc('osk', 'Osk', 'tag');
    const text = JSON.stringify({
      $format: CHARACTER_EXPORT_FORMAT,
      character,
      homebrew: [{ fileName: 'b.json', json: brew('BREW', [['Brought Bolt', 3]]) }],
    });
    await rebuildsAfter(() => characterRepo.importFromText(text));
    expect(await levelOf('Brought Bolt', 'BREW')).toBe(3);
  });

  it('restoreFullBackup, merged or in place of what is here', async () => {
    await stored(brew('OLD', [['Old Bolt', 1]]), 'old.json');
    const backup = parseFullBackup({
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [],
      homebrewFiles: [
        {
          id: 'hb-new',
          fileName: 'new.json',
          json: brew('NEW', [['New Bolt', 2]]),
          enabled: true,
          editable: false,
          addedAt: 1,
        },
      ],
      settings: [],
    });
    await rebuildsAfter(() => restoreFullBackup(backup, 'merge'));
    expect(await levelOf('Old Bolt', 'OLD')).toBe(1);
    expect(await levelOf('New Bolt', 'NEW')).toBe(2);
    // In place: what was here goes, even with nothing coming in to take its place.
    const empty = parseFullBackup({
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [],
      homebrewFiles: [],
      settings: [],
    });
    await rebuildsAfter(() => restoreFullBackup(empty, 'replace'));
    expect(await levelOf('Old Bolt', 'OLD')).toBeUndefined();
    expect(await levelOf('New Bolt', 'NEW')).toBeUndefined();
  });
});

describe('the announcement', () => {
  it('waits for the caller’s own transaction to commit, as the Workshop’s switches did', async () => {
    const zap = await stored(brew('HB', [['Zap', 1]]), 'zap.json');
    const zip = await stored(brew('HC', [['Zip', 2]]), 'zip.json');
    const before = await getRegistry();
    const signature = registrySignature();
    heard.mockClear();
    await db.transaction('rw', db.homebrewFiles, db.homebrewJson, async () => {
      await homebrewRepo.setEnabled(zap.id, false);
      // A repo method that opens a transaction of its own, nested in this one:
      // Dexie counts that one complete before anything is committed.
      await homebrewRepo.deleteMany([zip.id]);
      expect(heard).not.toHaveBeenCalled();
      expect(registrySignature()).toBe(signature);
    });
    expect(heard).toHaveBeenCalledOnce();
    expect(registrySignature()).toBe('');
    expect(await getRegistry()).not.toBe(before);
    expect(await levelOf('Zap', 'HB')).toBeUndefined();
    expect(await levelOf('Zip', 'HC')).toBeUndefined();
  });

  it('is not made for a write rolled back with the caller’s transaction', async () => {
    const zap = await stored(brew('HB', [['Zap', 1]]), 'zap.json');
    const before = await getRegistry();
    heard.mockClear();
    await expect(
      db.transaction('rw', db.homebrewFiles, async () => {
        await homebrewRepo.setEnabled(zap.id, false);
        throw new Error('changed my mind');
      }),
    ).rejects.toThrow('changed my mind');
    expect(heard).not.toHaveBeenCalled();
    expect(await getRegistry()).toBe(before);
    expect(await levelOf('Zap', 'HB')).toBe(1);
  });

  it('is not made when nothing was written: a file already here', async () => {
    const row = await homebrewRepo.prepare(brew('HB', [['Zap', 1]]), 'zap.json');
    await homebrewRepo.commit(row);
    const before = await getRegistry();
    heard.mockClear();
    expect((await homebrewRepo.commit(row)).duplicate).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    expect(await getRegistry()).toBe(before);
  });

  it('rebuilds the registry when the write leaves its signature as it was', async () => {
    // A file restored under the id and revision this device has already, with
    // other content: only the announcement can tell the registry.
    const here = await stored(brew('HB', [['Zap', 1]]), 'zap.json');
    expect(await levelOf('Zap', 'HB')).toBe(1);
    const signature = registrySignature();
    const backup = parseFullBackup({
      $format: BACKUP_FORMAT,
      exportedAt: '2026-12-01T12:00:00.000Z',
      characters: [],
      homebrewFiles: [{ ...here, json: brew('HB', [['Zap', 9]]) }],
      settings: [],
    });
    await rebuildsAfter(() => restoreFullBackup(backup, 'merge'));
    expect(await levelOf('Zap', 'HB')).toBe(9);
    expect(registrySignature()).toBe(signature);
  });
});
