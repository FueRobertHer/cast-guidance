import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import {
  CONTENT_SCOPE_KEY,
  parseContentScope,
  readContentScope,
  writeContentScope,
} from './contentScopeSetting';

beforeEach(async () => {
  await db.settings.clear();
});

describe('the content scope setting', () => {
  it('reads the free rules on a device that never chose', async () => {
    expect(await readContentScope()).toEqual({ scope: 'srd' });
  });

  it('stores the choice with when it was made, and reads it back', async () => {
    await writeContentScope('srd', new Date('2026-12-11T10:00:00.000Z'));
    const stored = { scope: 'srd', chosenAt: '2026-12-11T10:00:00.000Z' };
    expect((await db.settings.get(CONTENT_SCOPE_KEY))?.value).toEqual(stored);
    expect(await readContentScope()).toEqual(stored);
    await writeContentScope('full', new Date('2026-12-12T10:00:00.000Z'));
    expect(await readContentScope()).toEqual({
      scope: 'full',
      chosenAt: '2026-12-12T10:00:00.000Z',
    });
  });

  it('reads a choice still to make, and a choice answers it', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full', pending: true } });
    expect(await readContentScope()).toEqual({ scope: 'full', pending: true });
    await writeContentScope('full');
    expect(await readContentScope()).not.toHaveProperty('pending');
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a bare word', 'full'],
    ['a list', ['full']],
    ['a scope it does not know', { scope: 'everything' }],
    ['no scope', { pending: true }],
  ])('reads %s as the free rules', (_, value) => {
    expect(parseContentScope(value)).toEqual({ scope: 'srd' });
  });

  it('keeps only the fields it knows, as they should be', () => {
    expect(parseContentScope({ scope: 'srd', pending: 'yes', chosenAt: 7, extra: 1 })).toEqual({
      scope: 'srd',
    });
  });
});
