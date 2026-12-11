import 'fake-indexeddb/auto';
// The content scope is this device's own choice: a backup never carries it, so
// restoring one never turns all game data on, and never turns it off either.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONTENT_SCOPE_KEY,
  readContentScope,
  writeContentScope,
} from '@/data5e/contentScopeSetting';
import { db } from './db';

const { exportFullBackup, parseFullBackup, restoreFullBackup } = await import('./backup');

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

const roundTrip = async () => parseFullBackup(JSON.parse(JSON.stringify(await exportFullBackup())));

describe('the content scope in a full backup', () => {
  it('is left out of a backup taken with all game data on', async () => {
    await writeContentScope('full');
    await db.settings.put({ key: 'sourcePolicy', value: { mode: 'all', except: [] } });
    const envelope = await exportFullBackup();
    expect(envelope.settings.map((s) => s.key)).toEqual(['sourcePolicy']);
    // A file that holds one anyway is read without it.
    const edited = {
      ...envelope,
      settings: [...envelope.settings, { key: CONTENT_SCOPE_KEY, value: { scope: 'full' } }],
    };
    const parsed = parseFullBackup(JSON.parse(JSON.stringify(edited)));
    expect(parsed.settings.map((s) => s.key)).toEqual(['sourcePolicy']);
  });

  it.each(['merge', 'replace'] as const)(
    'is left as this device has it by a %s restore, even from a file that holds one',
    async (mode) => {
      await writeContentScope('full');
      const backup = await roundTrip();
      const edited = {
        ...backup,
        settings: [...backup.settings, { key: CONTENT_SCOPE_KEY, value: { scope: 'full' } }],
      };

      await db.settings.clear();
      await writeContentScope('srd', new Date('2026-12-11T10:00:00.000Z'));
      await restoreFullBackup(edited, mode);
      expect(await readContentScope()).toEqual({
        scope: 'srd',
        chosenAt: '2026-12-11T10:00:00.000Z',
      });

      // A device that never chose still has not.
      await db.settings.clear();
      await restoreFullBackup(edited, mode);
      expect(await db.settings.get(CONTENT_SCOPE_KEY)).toBe(undefined);
    },
  );
});
