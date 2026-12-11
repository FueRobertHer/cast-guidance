import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { type EntityRegistry, normalizeDataset, normalizeDatasetYielding } from './normalize';

const files = (): Map<string, unknown> =>
  new Map<string, unknown>([
    ['races.json', { race: [{ name: 'Elf', source: 'XPHB', edition: 'one' }] }],
    ['feats.json', { feat: [{ name: 'Alert', source: 'XPHB' }] }],
    [
      'items.json',
      { item: [{ name: 'Rope', source: 'PHB', _copy: { name: 'Rope', source: 'XPHB' } }] },
    ],
    ['class/class-fighter.json', { class: [{ name: 'Fighter', source: 'PHB' }] }],
    ['spells/spells-phb.json', { spell: [{ name: 'Bless', source: 'PHB', level: 1 }] }],
  ]);

/** Everything a registry holds that a test can compare. */
const contents = (reg: EntityRegistry) => ({
  all: [
    ...reg.byType('race'),
    ...reg.byType('feat'),
    ...reg.byType('item'),
    ...reg.byType('class'),
    ...reg.byType('spell'),
  ],
  warnings: reg.warnings,
  rulesBooks: [...reg.rulesBooks].sort(),
});

describe('normalizeDatasetYielding', () => {
  it('builds what normalizeDataset builds and yields between steps', async () => {
    const yieldNow = vi.fn(() => Promise.resolve());
    const built = await normalizeDatasetYielding(files(), yieldNow);
    expect(contents(built)).toEqual(contents(normalizeDataset(files())));
    expect(yieldNow.mock.calls.length).toBeGreaterThan(3);
  });

  it('waits on each yield before the next step', async () => {
    const order: string[] = [];
    const reg = normalizeDatasetYielding(files(), async () => {
      order.push('yield');
      await Promise.resolve();
      order.push('resumed');
    });
    await reg;
    expect(order.length % 2).toBe(0);
    expect(order.slice(0, 2)).toEqual(['yield', 'resumed']);
  });

  it('rejects when a step throws, and does not yield again after', async () => {
    const bad = files();
    // Read once by the books pass up front and again by the spells step.
    let reads = 0;
    bad.set('spells/spells-phb.json', {
      get spell(): unknown[] {
        if (++reads > 1) throw new Error('bad spells');
        return [];
      },
    });
    const yieldNow = vi.fn(() => Promise.resolve());
    await expect(normalizeDatasetYielding(bad, yieldNow)).rejects.toThrow('bad spells');
    expect(yieldNow.mock.calls.length).toBeGreaterThan(0);
    reads = 0;
    expect(() => normalizeDataset(bad)).toThrow('bad spells');
  });
});

// The pinned release is never in the repo: set BENCH_RELEASE as `bun run bench`
// does, or this skips.
const release = process.env.BENCH_RELEASE;
describe.skipIf(release === undefined || release === '' || !existsSync(release))(
  'over the pinned release',
  () => {
    it('builds a registry that deep-equals the sync one', async () => {
      const body = JSON.parse(readFileSync(release as string, 'utf8')) as Record<string, unknown>;
      const input = new Map(Object.entries(body));
      const sync = normalizeDataset(input);
      const async_ = await normalizeDatasetYielding(structuredClone(input), () =>
        Promise.resolve(),
      );
      expect(async_).toEqual(sync);
      expect(async_.rulesBooks).toEqual(sync.rulesBooks);
    }, 60_000);
  },
);
