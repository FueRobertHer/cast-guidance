import 'fake-indexeddb/auto';
// Switching the content scope rebuilds the registry in the scope chosen, and
// every page holding a registry reads it again, with nothing downloaded.
import { beforeEach, describe, expect, it } from 'vitest';
import { CONTENT_SCOPE_KEY } from '@/data5e/contentScopeSetting';
import { getRevision } from '@/data5e/landing';
import { getActiveTag } from '@/data5e/loader';
import { getRegistry, invalidateRegistry, registrySignature } from '@/data5e/registry';
import { dataCacheRepo } from '@/db/dataCacheRepo';
import { db } from '@/db/db';
import { chooseContentScope } from './contentScope';

const RELEASE: Record<string, unknown> = {
  'spells/spells-phb.json': {
    spell: [
      { name: 'Fireball', source: 'PHB', level: 3, srd: true },
      { name: "Tasha's Hideous Laughter", source: 'PHB', level: 1, srd: 'Hideous Laughter' },
    ],
  },
  'spells/spells-xge.json': { spell: [{ name: 'Toll the Dead', source: 'XGE', level: 0 }] },
};

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  for (const [path, json] of Object.entries(RELEASE)) {
    await dataCacheRepo.putFile({
      key: dataCacheRepo.key(getActiveTag(), path),
      tag: getActiveTag(),
      path,
      pack: 'essentials',
      json,
      bytes: 0,
      fetchedAt: 1,
    });
  }
  invalidateRegistry();
});

const spells = async () => (await getRegistry()).byType('spell').map((e) => e.name);

describe('choosing the content scope', () => {
  it('rebuilds the registry in the scope chosen, and has every reader read again', async () => {
    expect(await spells()).toEqual(['Fireball', "Tasha's Hideous Laughter", 'Toll the Dead']);
    const full = registrySignature();

    let revision = getRevision();
    await chooseContentScope('srd');
    expect(getRevision()).toBeGreaterThan(revision);
    expect(await spells()).toEqual(['Fireball', 'Hideous Laughter']);
    expect((await getRegistry()).isShelved('spell', 'Toll the Dead', 'XGE')).toBe(true);
    // The search index is keyed by the signature, so it follows the scope.
    expect(registrySignature()).not.toBe(full);
    expect(registrySignature()).toContain('|scope:srd');

    revision = getRevision();
    await chooseContentScope('full');
    expect(getRevision()).toBeGreaterThan(revision);
    expect(await spells()).toEqual(['Fireball', "Tasha's Hideous Laughter", 'Toll the Dead']);
    expect(registrySignature()).toBe(full);
  });

  it('is read by the registry however it was written, as another tab writes it', async () => {
    const before = await getRegistry();
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'srd' } });
    const after = await getRegistry();
    expect(after).not.toBe(before);
    expect(after.get('spell', 'Toll the Dead', 'XGE')).toBe(undefined);
  });
});
