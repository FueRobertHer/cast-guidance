// Real IndexedDB-backed coverage (TEST-002) for the transactional repo paths
// that were previously only verifiable in the browser. `fake-indexeddb/auto`
// installs an in-memory IndexedDB before Dexie is imported.
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newCharacterDoc } from '@/engine/types';
import { homebrewForExport } from '@/features/characters/homebrewExport';
import { CHARACTER_EXPORT_FORMAT } from '@/lib/guards';
import {
  collapsedKey,
  SHOW_SAVES_KEY,
  setSectionCollapsed,
  setShowSaves,
  setSpellFiltersOpen,
  spellFiltersKey,
} from '@/lib/playPrefs';
import { isQuotaError } from '@/lib/storageErrors';
import { injectIdbFault, removeIdbFaults } from '../../tests-fixtures/idbFaults';
import { characterRepo, partitionCharacterRows } from './characterRepo';
import { db, type HomebrewFileRow } from './db';
import { historyRepo } from './historyRepo';
import { homebrewRepo } from './homebrewRepo';

function brewFile(sourceId: string, spellName: string) {
  return {
    _meta: { sources: [{ json: sourceId, abbreviation: sourceId, full: sourceId }] },
    spell: [{ name: spellName, source: sourceId, level: 1 }],
  };
}

function exportText(character: unknown, homebrew: unknown[] = []): string {
  return JSON.stringify({ $format: CHARACTER_EXPORT_FORMAT, character, homebrew });
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

afterEach(async () => {
  await removeIdbFaults();
  vi.restoreAllMocks();
});

describe('characterRepo.importExport (IndexedDB-backed)', () => {
  it('commits the character and embedded homebrew, content-hashing identity', async () => {
    const doc = newCharacterDoc('hero-1', 'Imported', 'tag');
    const summary = await characterRepo.importFromText(
      exportText(doc, [{ fileName: 'b.json', json: brewFile('BREW', 'Zap') }]),
    );

    expect(summary).toMatchObject({ homebrewAdded: 1, homebrewSkipped: 0, renamed: false });
    expect(await db.characters.count()).toBe(1);
    const brews = await db.homebrewFiles.toArray();
    expect(brews).toHaveLength(1);
    expect(brews[0]?.id).toMatch(/^[0-9a-f]{64}$/); // content hash, not caller-supplied
    expect(brews[0]?.editable).toBe(false);
    expect(brews[0]?.sourceIds).toEqual(['BREW']);
  });

  it('recomputes homebrew id so a forged id cannot overwrite a local file', async () => {
    const victim: HomebrewFileRow = {
      id: 'LOCAL-VICTIM',
      fileName: 'victim.json',
      json: brewFile('VICTIM', 'Real Spell'),
      enabled: true,
      editable: true,
      sourceIds: ['VICTIM'],
      counts: { spell: 1 },
      addedAt: 1,
    };
    await db.homebrewFiles.put(victim);

    await characterRepo.importFromText(
      exportText(newCharacterDoc('h', 'H', 'tag'), [
        // Forges the victim's id, claims editable, with different content.
        {
          id: 'LOCAL-VICTIM',
          editable: true,
          fileName: 'evil.json',
          json: brewFile('ATTACKER', 'Evil'),
        },
      ]),
    );

    const stillVictim = await db.homebrewFiles.get('LOCAL-VICTIM');
    expect(stillVictim?.editable).toBe(true);
    expect(JSON.stringify(stillVictim?.json)).toContain('Real Spell');
    // The imported file landed under its own content hash, editable forced off.
    const imported = (await db.homebrewFiles.toArray()).find((r) => r.id !== 'LOCAL-VICTIM');
    expect(imported?.editable).toBe(false);
    expect(imported?.sourceIds).toEqual(['ATTACKER']);
  });

  it('renames on id collision and skips duplicate homebrew on re-import', async () => {
    const text = exportText(newCharacterDoc('dup-id', 'Dup', 'tag'), [
      { fileName: 'b.json', json: brewFile('BREW', 'Zap') },
    ]);
    const first = await characterRepo.importFromText(text);
    const second = await characterRepo.importFromText(text);

    expect(first.renamed).toBe(false);
    expect(second.renamed).toBe(true);
    expect(second.id).not.toBe('dup-id');
    expect(second.homebrewAdded).toBe(0);
    expect(second.homebrewSkipped).toBe(1);
    expect(await db.characters.count()).toBe(2);
    expect(await db.homebrewFiles.count()).toBe(1); // no duplicate homebrew
  });

  it('rolls the whole import back when the character write fails', async () => {
    const putSpy = vi
      .spyOn(db.characters, 'put')
      .mockRejectedValueOnce(new Error('simulated write failure'));

    await expect(
      characterRepo.importFromText(
        exportText(newCharacterDoc('h', 'H', 'tag'), [
          { fileName: 'b.json', json: brewFile('BREW', 'Zap') },
        ]),
      ),
    ).rejects.toThrow('simulated write failure');

    // The embedded homebrew add in the same transaction must not persist.
    expect(await db.homebrewFiles.count()).toBe(0);
    expect(await db.characters.count()).toBe(0);
    putSpy.mockRestore();
  });

  it('rolls back the files already added when a later homebrew add runs out of space', async () => {
    // The first embedded file goes in, the second is refused by the database
    // itself (not a mocked Table method), before the character is written.
    const fault = await injectIdbFault(db, { tables: ['homebrewFiles'], ops: ['add'], skip: 1 });

    const err = await characterRepo
      .importFromText(
        exportText(newCharacterDoc('h', 'H', 'tag'), [
          { fileName: 'a.json', json: brewFile('ALPHA', 'Zap') },
          { fileName: 'b.json', json: brewFile('BETA', 'Zip') },
        ]),
      )
      .then(
        () => undefined,
        (e: unknown) => e,
      );

    // The first add went through and the second was the one refused.
    expect(fault.attempts).toBe(2);
    expect(fault.hits).toBe(1);
    expect(isQuotaError(err)).toBe(true);
    expect(await db.homebrewFiles.count()).toBe(0);
    expect(await db.characters.count()).toBe(0);
  });

  it('rolls back the embedded homebrew when the database refuses the character', async () => {
    const fault = await injectIdbFault(db, { tables: ['characters'] });

    const err = await characterRepo
      .importFromText(
        exportText(newCharacterDoc('h', 'H', 'tag'), [
          { fileName: 'b.json', json: brewFile('BREW', 'Zap') },
        ]),
      )
      .then(
        () => undefined,
        (e: unknown) => e,
      );

    expect(fault.hits).toBe(1);
    expect(isQuotaError(err)).toBe(true);
    expect(await db.homebrewFiles.count()).toBe(0);
    expect(await db.characters.count()).toBe(0);
  });

  it('leaves the database untouched on malformed / future-version imports', async () => {
    await db.characters.put(newCharacterDoc('existing', 'Keep', 'tag'));

    await expect(characterRepo.importFromText('{ not json')).rejects.toThrow();
    await expect(
      characterRepo.importFromText(exportText({ id: 'x', schemaVersion: 9999, name: 'Future' })),
    ).rejects.toThrow();

    expect(await db.characters.count()).toBe(1); // only the pre-existing one
    expect((await db.characters.toArray())[0]?.id).toBe('existing');
  });
});

describe('characterRepo.prepareImport and commitImport (IndexedDB-backed)', () => {
  const text = () =>
    exportText(newCharacterDoc('hero-1', 'Imported', 'tag'), [
      { fileName: 'b.json', json: brewFile('BREW', 'Zap') },
    ]);

  it('prepares without writing to any table', async () => {
    const prepared = await characterRepo.prepareImport(text());
    expect(prepared.doc.id).toBe('hero-1');
    expect(prepared.homebrew.map((r) => r.sourceIds)).toEqual([['BREW']]);
    expect(prepared.bytes).toBe(new TextEncoder().encode(text()).byteLength);
    for (const table of db.tables) expect(await table.count()).toBe(0);
  });

  it('decides again at commit, so a file another tab added meanwhile is skipped', async () => {
    const prepared = await characterRepo.prepareImport(text());
    // Another tab imports the same homebrew and a character with the same id.
    await homebrewRepo.importJson(brewFile('BREW', 'Zap'), 'mine.json');
    await db.characters.put(newCharacterDoc('hero-1', 'Theirs', 'tag'));

    const summary = await characterRepo.commitImport(prepared);
    expect(summary).toMatchObject({ homebrewAdded: 0, homebrewSkipped: 1, renamed: true });
    expect(await db.homebrewFiles.count()).toBe(1);
    expect((await db.homebrewFiles.toArray())[0]?.fileName).toBe('mine.json');
    expect(await db.characters.count()).toBe(2);
  });

  it('stores a built-in condition another tool spelled in lowercase as the sheet spells it', async () => {
    const doc = newCharacterDoc('hero-2', 'Hand-written', 'tag');
    doc.play.conditions = [{ id: 'exhaustion', level: 1 }];
    const prepared = await characterRepo.prepareImport(exportText(doc));
    expect(prepared.doc.play.conditions).toEqual([{ id: 'Exhaustion', level: 1 }]);
    await characterRepo.commitImport(prepared);
    expect((await db.characters.get('hero-2'))?.play.conditions).toEqual([
      { id: 'Exhaustion', level: 1 },
    ]);
  });

  it('stamps embedded homebrew with the time of the commit', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const prepared = await characterRepo.prepareImport(text());
    now.mockReturnValue(5_000);
    await characterRepo.commitImport(prepared);
    expect((await db.homebrewFiles.toArray()).map((r) => r.addedAt)).toEqual([5_000]);
  });
});

describe('characterRepo.delete (IndexedDB-backed)', () => {
  it('removes the character and its history together', async () => {
    await characterRepo.put(newCharacterDoc('c1', 'A', 'tag'));
    await db.characterHistory.add({
      id: 'h1',
      charId: 'c1',
      at: 1,
      label: 'snapshot',
      doc: newCharacterDoc('c1', 'A', 'tag'),
    });

    await characterRepo.delete('c1');

    expect(await db.characters.count()).toBe(0);
    expect(await db.characterHistory.count()).toBe(0);
  });

  it("leaves none of the character's Play tab keys, and keeps everyone else's", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (k: string) => store.get(k) ?? null,
      key: (i: number) => [...store.keys()][i] ?? null,
      removeItem: (k: string) => void store.delete(k),
      setItem: (k: string, v: string) => void store.set(k, v),
    } satisfies Storage);
    try {
      await characterRepo.put(newCharacterDoc('c1', 'A', 'tag'));
      setSectionCollapsed('c1', 'spells', true);
      setSectionCollapsed('c2', 'spells', true);
      setSpellFiltersOpen('c1', true);
      setSpellFiltersOpen('c2', true);
      setShowSaves(true);

      await characterRepo.delete('c1');

      expect([...store.keys()].sort()).toEqual(
        [collapsedKey('c2'), spellFiltersKey('c2'), SHOW_SAVES_KEY].sort(),
      );
    } finally {
      setShowSaves(false);
      vi.unstubAllGlobals();
    }
  });
});

// REL-007 (#98): every write stamps an opaque revision, and the session's save
// is checked against the one it last read. The revision never leaves the repo.
describe('characterRepo revisions (IndexedDB-backed)', () => {
  const stored = () => db.characters.get('c1');

  it('stamps a fresh revision on every write, and never hands it out', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await characterRepo.put(doc);
    const first = (await stored())?.revision;
    expect(first).toEqual(expect.any(String));

    const result = await characterRepo.save(
      { ...doc, notes: 'x' },
      {
        kind: 'revision',
        revision: first,
        content: doc,
      },
    );
    const second = (await stored())?.revision;
    expect(result).toEqual({ status: 'saved', revision: second });
    expect(second).not.toBe(first);

    // Every read strips it, so no export, preview or snapshot carries it.
    expect(await characterRepo.get('c1')).not.toHaveProperty('revision');
    expect((await characterRepo.list())[0]).not.toHaveProperty('revision');
    expect((await characterRepo.listSafe()).characters[0]).not.toHaveProperty('revision');
    const read = await characterRepo.getWithRevision('c1');
    expect(read?.doc).not.toHaveProperty('revision');
    expect(read?.revision).toBe(second);
    expect(partitionCharacterRows([{ ...doc, revision: 'r' }]).characters[0]).not.toHaveProperty(
      'revision',
    );
  });

  it('refuses a save on a stale revision and leaves the row exactly as it was', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await characterRepo.put(doc);
    const before = await stored();

    const result = await characterRepo.save(
      { ...doc, name: 'Stale' },
      {
        kind: 'revision',
        revision: 'an-older-one',
        content: doc,
      },
    );

    expect(result).toEqual({ status: 'conflict' });
    expect(await stored()).toEqual(before);
  });

  it('refuses a save when the content is not the copy expected, whatever the revision', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await characterRepo.put(doc);
    const revision = (await stored())?.revision;

    const result = await characterRepo.save(
      { ...doc, notes: 'mine' },
      {
        kind: 'revision',
        revision,
        content: { ...doc, name: 'What this tab thought was stored' },
      },
    );
    expect(result).toEqual({ status: 'conflict' });
  });

  it('saves over a row from before revisions, which has none', async () => {
    // Every existing character is such a row on the day this ships: treating
    // it as a conflict would refuse everyone's first save.
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await db.characters.put(doc);

    const result = await characterRepo.save(
      { ...doc, name: 'Saved' },
      {
        kind: 'revision',
        revision: undefined,
        content: doc,
      },
    );
    expect(result.status).toBe('saved');
    expect((await stored())?.name).toBe('Saved');
  });

  it('writes nothing for a missing row, unless it is expected to be absent', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    const expectAt = { kind: 'revision' as const, revision: 'r', content: doc };
    expect(await characterRepo.save(doc, expectAt)).toEqual({ status: 'missing' });
    expect(await stored()).toBeUndefined();

    expect((await characterRepo.save(doc, { kind: 'absent' })).status).toBe('saved');
    expect((await stored())?.name).toBe('Wren');
    // Present now, so a second create is refused.
    const again = await characterRepo.save({ ...doc, name: 'Again' }, { kind: 'absent' });
    expect(again).toEqual({ status: 'conflict' });
  });

  it('calls a refused save that would change nothing saved, without writing', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await characterRepo.put(doc);
    const before = await stored();

    const result = await characterRepo.save(doc, { kind: 'revision', revision: 'old' });
    expect(result).toEqual({ status: 'saved', revision: before?.revision });
    expect(await stored()).toEqual(before);
  });

  it('decides inside one transaction, so of two racing saves on one revision only one lands', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await characterRepo.put(doc);
    const revision = (await stored())?.revision;
    const expectAt = { kind: 'revision' as const, revision, content: doc };

    // The second save starts while the first has read the row and not yet
    // written, outside the first's transaction. Checked in a transaction of
    // its own, the read would race the write and both would pass.
    const get = db.characters.get.bind(db.characters);
    let second: Promise<unknown> | undefined;
    vi.spyOn(db.characters, 'get').mockImplementationOnce(((key: string) =>
      get(key).then((row) => {
        second = Dexie.ignoreTransaction(() =>
          characterRepo.save({ ...doc, name: 'Second' }, expectAt),
        );
        return row;
      })) as typeof db.characters.get);

    const first = await characterRepo.save({ ...doc, name: 'First' }, expectAt);
    expect(first.status).toBe('saved');
    expect(await second).toEqual({ status: 'conflict' });
    expect((await stored())?.name).toBe('First');
  });

  it('gives an import its own revision, whatever the file says', async () => {
    const doc = { ...newCharacterDoc('c1', 'Wren', 'tag'), revision: 'from-the-file' };
    const prepared = await characterRepo.prepareImport(exportText(doc));
    expect(prepared.doc).not.toHaveProperty('revision');
    await characterRepo.commitImport(prepared);
    const revision = (await stored())?.revision;
    expect(revision).toEqual(expect.any(String));
    expect(revision).not.toBe('from-the-file');
  });

  it('never repeats a revision when a deleted character is imported again under its id', async () => {
    // A counter would start over at the same value, and a tab still holding
    // that value from before the delete would save over the import.
    const text = exportText(newCharacterDoc('c1', 'Wren', 'tag'));
    await characterRepo.importFromText(text);
    const before = (await stored())?.revision;
    await characterRepo.delete('c1');
    await characterRepo.importFromText(text);
    expect((await stored())?.revision).not.toBe(before);
  });

  it('gives a duplicate a revision of its own', async () => {
    await characterRepo.put(newCharacterDoc('c1', 'Wren', 'tag'));
    const copy = await characterRepo.duplicate('c1');
    const copyRow = await db.characters.get(copy?.id ?? '');
    expect(copyRow?.revision).toEqual(expect.any(String));
    expect(copyRow?.revision).not.toBe((await stored())?.revision);
  });

  it('renames by patching the name alone, with a new revision', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await characterRepo.put(doc);
    // Another tab's HP save landed after the roster read its copy.
    const row = await stored();
    if (row === undefined) throw new Error('no row');
    await db.characters.put({ ...row, play: { ...row.play, currentHp: 3 } });

    expect(await characterRepo.rename('c1', 'Wren the Bold')).toBe(true);
    const after = await stored();
    expect([after?.name, after?.play.currentHp]).toEqual(['Wren the Bold', 3]);
    expect(after?.revision).not.toBe(row.revision);
    expect(await characterRepo.rename('gone', 'Nobody')).toBe(false);
    expect(await db.characters.get('gone')).toBeUndefined();
  });

  it('creates under a fresh id rather than over a character that has the id', async () => {
    const theirs = newCharacterDoc('c1', 'Theirs', 'tag');
    await characterRepo.put(theirs);

    const created = await characterRepo.create(newCharacterDoc('c1', 'Mine', 'tag'));
    expect(created.id).not.toBe('c1');
    expect((await stored())?.name).toBe('Theirs');
    expect((await db.characters.get(created.id))?.name).toBe('Mine');
    // A free id is kept.
    expect((await characterRepo.create(newCharacterDoc('c2', 'New', 'tag'))).id).toBe('c2');
  });

  it('reports each write to the characters table, and only those', async () => {
    const listener = vi.fn();
    const stop = characterRepo.onChange(listener);
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await characterRepo.put(doc);
    await characterRepo.rename('c1', 'Wren the Bold');
    await homebrewRepo.importJson(brewFile('BREW', 'Zap'), 'b.json');
    // Its history is another table, whose name only starts the same.
    await historyRepo.record(doc, 'Snapshot');
    await characterRepo.delete('c1');
    stop();
    await characterRepo.put(doc);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('reports a page back from the back-forward cache, which may have missed writes', () => {
    // Dexie's own notice for that case names no table, only `all`.
    const listener = vi.fn();
    const stop = characterRepo.onChange(listener);
    Dexie.on.storagemutated.fire({ all: {} } as unknown as Parameters<
      typeof Dexie.on.storagemutated.fire
    >[0]);
    stop();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('characterRepo.patchMeta (IndexedDB-backed)', () => {
  const OLD_STAMP = '2020-01-01T00:00:00.000Z';

  async function seedCharacter(id = 'c1') {
    const doc = newCharacterDoc(id, 'Wren', 'tag');
    await db.characters.put({ ...doc, updatedAt: OLD_STAMP, revision: 'rev-0' });
    const row = await db.characters.get(id);
    if (row === undefined) throw new Error('expected seeded row');
    return row;
  }

  it('sets and clears pinned, bumping revision while preserving updatedAt', async () => {
    const before = await seedCharacter();
    const listener = vi.fn();
    const stop = characterRepo.onChange(listener);

    try {
      expect(await characterRepo.patchMeta('c1', { pinned: true })).toBe(true);
      const pinned = await db.characters.get('c1');
      expect(pinned?.pinned).toBe(true);
      expect(pinned?.revision).not.toBe(before.revision);
      expect(pinned?.updatedAt).toBe(OLD_STAMP);
      expect(listener).toHaveBeenCalledTimes(1);

      expect(await characterRepo.patchMeta('c1', { pinned: false })).toBe(true);
      const unpinned = await db.characters.get('c1');
      expect(unpinned).toBeDefined();
      expect('pinned' in (unpinned ?? {})).toBe(false);
      expect(unpinned?.revision).not.toBe(pinned?.revision);
      expect(unpinned?.updatedAt).toBe(OLD_STAMP);
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      stop();
    }
  });

  it('sets, trims, and clears campaign, bumping both revision and updatedAt', async () => {
    const before = await seedCharacter();

    expect(await characterRepo.patchMeta('c1', { campaign: '  Curse of Strahd  ' })).toBe(true);
    const tagged = await db.characters.get('c1');
    expect(tagged?.campaign).toBe('Curse of Strahd');
    expect(tagged?.revision).not.toBe(before.revision);
    expect(tagged?.updatedAt).not.toBe(OLD_STAMP);

    // Stamp an earlier updatedAt before clearing so the bump is deterministic.
    if (tagged === undefined) throw new Error('expected row');
    await db.characters.put({ ...tagged, updatedAt: OLD_STAMP });

    expect(await characterRepo.patchMeta('c1', { campaign: '   ' })).toBe(true);
    const cleared = await db.characters.get('c1');
    expect(cleared).toBeDefined();
    expect('campaign' in (cleared ?? {})).toBe(false);
    expect(cleared?.revision).not.toBe(tagged.revision);
    expect(cleared?.updatedAt).not.toBe(OLD_STAMP);
  });

  it('preserves concurrent edits to other fields in the stored row', async () => {
    const row = await seedCharacter();
    // Another tab updates HP and notes before the roster patches metadata.
    await db.characters.put({
      ...row,
      notes: 'from another tab',
      play: { ...row.play, currentHp: 7 },
    });

    expect(await characterRepo.patchMeta('c1', { pinned: true, campaign: 'Icewind Dale' })).toBe(
      true,
    );
    const after = await db.characters.get('c1');
    expect(after?.pinned).toBe(true);
    expect(after?.campaign).toBe('Icewind Dale');
    expect(after?.notes).toBe('from another tab');
    expect(after?.play.currentHp).toBe(7);
  });

  it('skips writing on a no-op, leaving revision, updatedAt, and onChange untouched', async () => {
    const doc = newCharacterDoc('c1', 'Wren', 'tag');
    await db.characters.put({
      ...doc,
      pinned: true,
      campaign: 'Curse of Strahd',
      updatedAt: OLD_STAMP,
      revision: 'rev-keep',
    });

    const listener = vi.fn();
    const stop = characterRepo.onChange(listener);
    try {
      expect(await characterRepo.patchMeta('c1', { pinned: true })).toBe(true);
      expect(await characterRepo.patchMeta('c1', { campaign: '  Curse of Strahd  ' })).toBe(true);
      expect(await characterRepo.patchMeta('c1', {})).toBe(true);

      const after = await db.characters.get('c1');
      expect(after?.revision).toBe('rev-keep');
      expect(after?.updatedAt).toBe(OLD_STAMP);
      expect(listener).not.toHaveBeenCalled();

      // Also a no-op when clearing fields that are already unset.
      await db.characters.put({ ...doc, updatedAt: OLD_STAMP, revision: 'rev-clean' });
      listener.mockClear();
      expect(await characterRepo.patchMeta('c1', { pinned: false, campaign: '   ' })).toBe(true);
      const clean = await db.characters.get('c1');
      expect(clean?.revision).toBe('rev-clean');
      expect(clean?.updatedAt).toBe(OLD_STAMP);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  it('returns false without writing or firing onChange when the character is missing', async () => {
    const listener = vi.fn();
    const stop = characterRepo.onChange(listener);
    try {
      expect(await characterRepo.patchMeta('missing', { pinned: true })).toBe(false);
      expect(await db.characters.get('missing')).toBeUndefined();
      expect(listener).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });
});

describe('a character export carrying part of a book', () => {
  const META = {
    sources: [{ json: 'FCEmber', full: 'Ember Codex' }],
    convertedFrom: { format: 'fc5-compendium', fileName: 'all.xml' },
  };
  const BOOK = {
    _meta: META,
    spell: [
      { name: 'Ember Lance', source: 'FCEmber', level: 1 },
      { name: 'Ember Ward', source: 'FCEmber', level: 1 },
    ],
  };
  const PART = {
    _meta: { ...META, convertedFrom: { ...META.convertedFrom, subset: true } },
    spell: [BOOK.spell[0]],
  };
  const hero = () => {
    const doc = newCharacterDoc('hero', 'Aria', 'tag');
    doc.spellcasting = {
      wizard: { known: [{ name: 'Ember Lance', source: 'FCEmber' }], prepared: [] },
    };
    return doc;
  };

  it('is skipped where the book is here in a row that still carries its content', async () => {
    const { books } = await homebrewRepo.prepareBooks(BOOK, 'all.xml');
    const [row] = books;
    if (row === undefined) throw new Error('no book');
    // Written as rows were before the content had a table of its own.
    await db.homebrewFiles.put(row);
    expect(await db.homebrewJson.get(row.id)).toBeUndefined();
    const summary = await characterRepo.importFromText(
      exportText(hero(), [{ fileName: 'all.xml', json: PART }]),
    );
    expect(summary).toMatchObject({ homebrewAdded: 0, homebrewSkipped: 1 });
  });

  it('is skipped where the book is here', async () => {
    const { books } = await homebrewRepo.prepareBooks(BOOK, 'all.xml');
    await homebrewRepo.commitBooks(books);
    const summary = await characterRepo.importFromText(
      exportText(hero(), [{ fileName: 'all.xml', json: PART }]),
    );
    expect(summary).toMatchObject({ homebrewAdded: 0, homebrewSkipped: 1 });
    expect((await homebrewRepo.listMetaSafe()).files.map((f) => f.subset)).toEqual([undefined]);
  });

  it('adds what the book here from the same file lacks, keeping one copy', async () => {
    const older = { ...BOOK, spell: [BOOK.spell[1]] };
    const { books } = await homebrewRepo.prepareBooks(older, 'all.xml');
    await homebrewRepo.commitBooks(books);
    const [before] = (await homebrewRepo.listMetaSafe()).files;
    await homebrewRepo.setEnabled(before?.id ?? '', false);
    const summary = await characterRepo.importFromText(
      exportText(hero(), [{ fileName: 'all (1).xml', json: PART }]),
    );
    expect(summary).toMatchObject({ homebrewAdded: 0, homebrewMerged: 1, homebrewSkipped: 0 });
    const stored = (await homebrewRepo.listMetaSafe()).files;
    expect(stored).toHaveLength(1);
    // The same copy, its switch and place kept, now holding both spells.
    expect(stored[0]).toMatchObject({
      id: before?.id,
      enabled: false,
      addedAt: before?.addedAt,
      counts: { spell: 2 },
    });
    expect(stored[0]?.subset).toBeUndefined();
    // A new rev, so the registry and search signature see the new content.
    expect(stored[0]?.rev).toBe((before?.rev ?? 0) + 1);
    const { file } = await homebrewRepo.getSafe(before?.id ?? '');
    expect((file?.json.spell as { name: string }[] | undefined)?.map((e) => e.name)).toEqual([
      'Ember Ward',
      'Ember Lance',
    ]);
  });

  it('takes no entry of another book into the copy here, and skips a part with nothing else', async () => {
    const { books } = await homebrewRepo.prepareBooks(BOOK, 'all.xml');
    await homebrewRepo.commitBooks(books);
    const [before] = (await homebrewRepo.listMetaSafe()).files;
    // A hand-edited part carrying an entry of another book.
    const stray = { ...PART, spell: [...PART.spell, { name: 'Zap', source: 'OTHER', level: 1 }] };
    const summary = await characterRepo.importFromText(
      exportText(hero(), [{ fileName: 'all.xml', json: stray }]),
    );
    expect(summary).toMatchObject({ homebrewAdded: 0, homebrewMerged: 0, homebrewSkipped: 1 });
    const stored = (await homebrewRepo.listMetaSafe()).files;
    expect(stored).toEqual([before]);
  });

  it('comes in beside the copy another file brought when that copy lacks an entry', async () => {
    const { books } = await homebrewRepo.prepareBooks(
      { ...BOOK, spell: [BOOK.spell[1]] },
      'other.xml',
    );
    await homebrewRepo.commitBooks(books);
    const summary = await characterRepo.importFromText(
      exportText(hero(), [{ fileName: 'all.xml', json: PART }]),
    );
    expect(summary).toMatchObject({ homebrewAdded: 1, homebrewMerged: 0 });
    const stored = (await homebrewRepo.listMetaSafe()).files;
    expect(stored.map((f) => [f.fileName, f.subset ?? false]).sort()).toEqual([
      ['all.xml', true],
      ['other.xml', false],
    ]);
  });

  it('keeps one part of a book however many characters bring parts of it', async () => {
    const ward = { ...PART, spell: [BOOK.spell[1]] };
    await characterRepo.importFromText(exportText(hero(), [{ fileName: 'all.xml', json: PART }]));
    const summary = await characterRepo.importFromText(
      exportText(hero(), [{ fileName: 'all.xml', json: ward }]),
    );
    expect(summary).toMatchObject({ homebrewAdded: 0, homebrewMerged: 1 });
    const stored = (await homebrewRepo.listMetaSafe()).files;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ subset: true, counts: { spell: 2 } });
    // Two parts in one export become one copy too.
    await db.homebrewFiles.clear();
    await db.homebrewJson.clear();
    const both = await characterRepo.importFromText(
      exportText(hero(), [
        { fileName: 'all.xml', json: PART },
        { fileName: 'all.xml', json: ward },
      ]),
    );
    expect(both).toMatchObject({ homebrewAdded: 1, homebrewMerged: 0 });
    expect((await homebrewRepo.listMetaSafe()).files).toMatchObject([
      { subset: true, counts: { spell: 2 } },
    ]);
  });

  it('round-trips: a character exported here and imported here again adds no homebrew', async () => {
    const { books } = await homebrewRepo.prepareBooks(BOOK, 'all.xml');
    await homebrewRepo.commitBooks(books);
    const doc = hero();
    await characterRepo.importFromText(exportText(doc, []));
    const exported = homebrewForExport(doc, (await homebrewRepo.enabledSafe()).files);
    const summary = await characterRepo.importFromText(exportText(doc, exported));
    expect(summary).toMatchObject({ renamed: true, homebrewAdded: 0, homebrewMerged: 0 });
    expect((await homebrewRepo.listMetaSafe()).files).toHaveLength(1);

    // And on a device with only a part of the book, the part it exports comes back the same way.
    await db.homebrewFiles.clear();
    await db.homebrewJson.clear();
    await characterRepo.importFromText(exportText(doc, exported));
    const fromPart = homebrewForExport(doc, (await homebrewRepo.enabledSafe()).files);
    const again = await characterRepo.importFromText(exportText(doc, fromPart));
    expect(again).toMatchObject({ homebrewAdded: 0, homebrewMerged: 0, homebrewSkipped: 1 });
    expect((await homebrewRepo.listMetaSafe()).files).toHaveLength(1);
  });

  it('comes in as a part where it is not, and the whole book replaces it, switch and all', async () => {
    await characterRepo.importFromText(exportText(hero(), [{ fileName: 'all.xml', json: PART }]));
    const [part] = (await homebrewRepo.listMetaSafe()).files;
    expect(part).toMatchObject({ book: 'Ember Codex', subset: true, counts: { spell: 1 } });
    await homebrewRepo.setEnabled(part?.id ?? '', false);

    const { books } = await homebrewRepo.prepareBooks(BOOK, 'all.xml');
    expect((await homebrewRepo.commitBooks(books)).replaced).toBe(1);
    const stored = (await homebrewRepo.listMetaSafe()).files;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ counts: { spell: 2 }, enabled: false });
    expect(stored[0]?.subset).toBeUndefined();
  });
});
