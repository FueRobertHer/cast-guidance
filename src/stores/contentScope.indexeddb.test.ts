import 'fake-indexeddb/auto';
// Switching the content scope rebuilds the registry in the scope chosen, and
// every page holding a registry reads it again, with nothing downloaded.
import { beforeEach, describe, expect, it } from 'vitest';
import { DATA_TAG } from '@/data5e/config';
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
  // Pinned, so tag resolution (which the registry waits for) reads it
  // rather than asking the network for the latest release.
  await db.settings.put({ key: 'dataTag', value: DATA_TAG });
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
    // A device that never chose shows the free rules.
    expect(await spells()).toEqual(['Fireball', 'Hideous Laughter']);
    expect((await getRegistry()).isShelved('spell', 'Toll the Dead', 'XGE')).toBe(true);
    const srd = registrySignature();
    expect(srd).toContain('|scope:srd');

    let revision = getRevision();
    await chooseContentScope('full');
    expect(getRevision()).toBeGreaterThan(revision);
    expect(await spells()).toEqual(['Fireball', "Tasha's Hideous Laughter", 'Toll the Dead']);
    // The search index is keyed by the signature, so it follows the scope.
    expect(registrySignature()).not.toBe(srd);
    expect(registrySignature()).not.toContain('|scope:');

    revision = getRevision();
    await chooseContentScope('srd');
    expect(getRevision()).toBeGreaterThan(revision);
    expect(await spells()).toEqual(['Fireball', 'Hideous Laughter']);
    expect((await getRegistry()).isShelved('spell', 'Toll the Dead', 'XGE')).toBe(true);
    expect(registrySignature()).toBe(srd);
  });

  it('is read by the registry however it was written, as another tab writes it', async () => {
    const before = await getRegistry();
    expect(before.get('spell', 'Toll the Dead', 'XGE')).toBe(undefined);
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
    const after = await getRegistry();
    expect(after).not.toBe(before);
    expect(after.get('spell', 'Toll the Dead', 'XGE')).toBeDefined();
  });
});
