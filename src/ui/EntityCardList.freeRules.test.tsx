// @vitest-environment jsdom
import 'fake-indexeddb/auto';
// A picker under the free rules: one line over the list says so and where the
// rest is, and each badge names the SRD that puts the entry there rather than
// a book.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SCOPE_KEY } from '@/data5e/contentScopeSetting';
import type { Entity } from '@/data5e/copyMod';
import type { SourcePolicy } from '@/data5e/sourceFilter';
import { db } from '@/db/db';
import { useContentScope } from '@/stores/contentScope';
import { EntityCardList } from './EntityCardList';
import { FREE_RULES_NOTE } from './gameContent';

vi.mock('@/stores/sourcePolicy', () => ({
  useSourcePolicy: (): SourcePolicy => ({ mode: 'all', except: [] }),
}));

const spells: Entity[] = [
  { name: 'Fireball', source: 'PHB', srd: true },
  { name: 'Fireball', source: 'XPHB', srd52: true },
  { name: 'Hideous Laughter', source: 'PHB', srd: 'Hideous Laughter' },
];

/** The stored scope once it is read, so a test can tell "nothing" from "not yet". */
function ScopeRead() {
  return <output>{useContentScope()?.scope ?? 'reading'}</output>;
}

/** The picker, once the stored scope is read. */
async function renderPicker(scope: 'srd' | 'full') {
  await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope } });
  render(
    <>
      <EntityCardList entities={spells} onSelect={vi.fn()} />
      <ScopeRead />
    </>,
  );
  await screen.findByText(scope, { selector: 'output' });
}

beforeEach(async () => {
  await db.settings.clear();
});

afterEach(cleanup);

describe('EntityCardList under the free rules', () => {
  it('says the free rules are showing, over the list', async () => {
    await renderPicker('srd');
    expect(screen.getByText(FREE_RULES_NOTE)).toBeTruthy();
  });

  it('names each printing by its SRD, in the switch and on the badge', async () => {
    await renderPicker('srd');
    const books = [
      ...screen.getByRole('group', { name: 'Fireball, printed in' }).querySelectorAll('button'),
    ];
    expect(books.map((b) => b.textContent).sort()).toEqual(['SRD 5.1', 'SRD 5.2']);
    expect(books.map((b) => b.getAttribute('aria-label')).sort()).toEqual([
      'SRD 5.1, System Reference Document 5.1',
      'SRD 5.2, System Reference Document 5.2',
    ]);
    // The card says which printing a tap picks, the SRD in words.
    expect(
      screen.getByRole('button', { name: /^Fireball, System Reference Document 5\.[12]$/ }),
    ).toBeTruthy();
    // A name in one printing keeps its badge.
    expect(screen.getByRole('button', { name: 'Hideous Laughter' })).toBeTruthy();
    const badges = screen
      .getAllByTitle('System Reference Document 5.1')
      .filter((e) => e.querySelector('.sr-only') !== null);
    expect(badges.map((b) => b.textContent)).toEqual(['SRD 5.1System Reference Document 5.1']);
  });

  it('shows the books, and no line, under all game data', async () => {
    await renderPicker('full');
    expect(screen.queryByText(FREE_RULES_NOTE)).toBeNull();
    const books = [
      ...screen.getByRole('group', { name: 'Fireball, printed in' }).querySelectorAll('button'),
    ];
    expect(books.map((b) => b.textContent).sort()).toEqual(['PHB', 'XPHB']);
  });
});
