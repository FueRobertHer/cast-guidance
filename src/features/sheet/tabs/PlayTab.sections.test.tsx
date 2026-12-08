// @vitest-environment jsdom
// Play's second column folds card by card (DS-001 PlaySection; plan PR 10):
// each card's heading is a button that folds it, and a folded card says what
// is left in its heading. The fold is kept per character on this device, and a
// card with nothing in it is not drawn at all.
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classEntry,
  HARNESS_TIMEOUT,
  left,
  renderSheet,
  resetSheetHarness,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';

vi.mock('@/data5e/loader', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

vi.setConfig({ testTimeout: HARNESS_TIMEOUT });

afterEach(resetSheetHarness);

/**
 * A Warrior 5 / Sorcerer 3 with a longsword: Resources (Sorcery Points),
 * Attacks (the longsword and an unarmed strike), Keep in mind (Extra
 * Attack) and the Sorcerer's spellcasting, with six slots.
 */
function blade(name = 'Blade') {
  const doc = testCharacter(name, [classEntry('Warrior', 5), classEntry('Sorcerer', 3)], {
    str: 16,
    cha: 14,
  });
  const bolt = { name: 'Searing Bolt', source: 'TST' };
  doc.spellcasting = { 'sorcerer|tst': { known: [bolt], prepared: [bolt] } };
  doc.equipment = [
    { id: 'w1', ref: { name: 'Longsword', source: 'TST' }, qty: 1, equipped: true, attuned: false },
  ];
  return doc;
}

/** Each card's fold button, in page order: its name and whether it is open. */
const folds = () =>
  [...document.querySelectorAll<HTMLButtonElement>('h2 > button[aria-expanded]')].map(
    (b) => `${b.textContent ?? ''}${b.getAttribute('aria-expanded') === 'true' ? '' : ' (folded)'}`,
  );

const fold = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('a Play card that folds', () => {
  it('folds from its heading, keeps its place, and says what is left', async () => {
    await renderSheet(blade());
    expect(folds()).toEqual(['Resources', 'Attacks', 'Keep in mind', 'Sorcerer spellcasting']);
    expect(screen.getAllByRole('button', { name: /Longsword/ }).length).toBeGreaterThan(0);

    fold('Attacks');
    // The summary joins the button's name only while folded, after a space.
    const attacks = screen.getByRole('button', { name: 'Attacks 2 attacks' });
    expect(attacks.getAttribute('aria-expanded')).toBe('false');
    expect(folds()).toEqual([
      'Resources',
      'Attacks 2 attacks (folded)',
      'Keep in mind',
      'Sorcerer spellcasting',
    ]);
    // What it held is out of reach, not just out of sight.
    expect(screen.queryAllByRole('button', { name: /Longsword/ })).toEqual([]);

    fireEvent.click(attacks);
    expect(screen.getByRole('button', { name: 'Attacks' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(screen.getAllByRole('button', { name: /Longsword/ }).length).toBeGreaterThan(0);
  });

  it('keeps Spellcasting’s DC and attack in sight, and counts the slots left as the grid does', async () => {
    // A 1st-level slot spent: 3 of 4 and 2 of 2 left.
    const doc = blade();
    doc.play.slotsSpent = [1, 0];
    await renderSheet(doc);
    expect(left('Level 1 slot')).toBe(3);
    expect(left('Level 2 slot')).toBe(2);

    expect(screen.getByRole('button', { name: 'Cast · 2d6' })).toBeTruthy();

    fold('Sorcerer spellcasting');
    const head = screen.getByRole('button', { name: 'Sorcerer spellcasting 5 slots left' });
    // The badges stay outside what folds, so in sight.
    const body = document.getElementById(head.getAttribute('aria-controls') ?? '');
    expect(body?.hidden).toBe(true);
    for (const badge of [screen.getByText('Save DC'), screen.getByText('Attack')]) {
      expect(body?.contains(badge)).toBe(false);
      expect(badge.closest('[hidden]')).toBeNull();
    }
    expect(screen.queryByRole('button', { name: /^Level 1 slot/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cast · 2d6' })).toBeNull();
  });

  it('remembers each card’s fold for its own character, through a reload', async () => {
    const doc = blade();
    await renderSheet(doc);
    fold('Attacks');
    fold(/^Resources/);
    cleanup();

    await renderSheet(doc);
    expect(folds()).toEqual([
      expect.stringMatching(/^Resources .* \(folded\)$/),
      'Attacks 2 attacks (folded)',
      'Keep in mind',
      'Sorcerer spellcasting',
    ]);
    cleanup();

    // Another character's cards are its own.
    await renderSheet(blade('Edge'));
    expect(folds()).toEqual(['Resources', 'Attacks', 'Keep in mind', 'Sorcerer spellcasting']);
  });

  it('draws no card with nothing in it', async () => {
    // A Mage 1: no pools, no options, no granted spells, no actions.
    await renderSheet(testCharacter('Plain', [classEntry('Mage', 1)], { int: 16 }));
    expect(folds()).toEqual(['Attacks', 'Mage spellcasting']);
    expect(screen.queryByRole('heading', { name: /^Keep in mind/ })).toBeNull();
  });
});

// The jump strip (DS PlaySection; plan PR 18b), on the tab itself: jsdom has
// no matchMedia, so the tab is drawn as on a phone, one column, Rests last.
describe('the jump strip on Play', () => {
  const pills = () =>
    within(screen.getByRole('navigation', { name: 'Jump to section' }))
      .getAllByRole('link')
      .map((a) => `${a.textContent ?? ''} ${a.getAttribute('href') ?? ''}`);

  it('has a pill for each part drawn, in the order the cards are drawn', async () => {
    await renderSheet(blade());
    expect(pills()).toEqual([
      'HP #play-vitals',
      'Resources #play-resources',
      'Attacks #play-attacks',
      'Keep in mind #play-combat-options',
      'Spells #play-spellcasting',
      'Rests #play-rests',
    ]);
    // Each pill's part is there to jump to, and is the card it names.
    expect(document.getElementById('play-attacks')?.querySelector('h2')?.textContent).toBe(
      'Attacks',
    );
    expect(document.getElementById('play-vitals')?.textContent).toMatch(/^Hit points/);
    expect(
      within(document.getElementById('play-rests') as HTMLElement).getByRole('button', {
        name: 'Long rest',
      }),
    ).toBeTruthy();
  });

  it('keeps a folded card’s pill, and has none for a card with nothing in it', async () => {
    await renderSheet(testCharacter('Plain', [classEntry('Mage', 1)], { int: 16 }));
    expect(pills()).toEqual([
      'HP #play-vitals',
      'Attacks #play-attacks',
      'Spells #play-spellcasting',
      'Rests #play-rests',
    ]);
    fold('Attacks');
    // Folded, the card keeps its section, so its pill still has a part to jump to.
    const attacks = document.getElementById('play-attacks');
    expect(attacks?.querySelector('h2 > button')?.getAttribute('aria-expanded')).toBe('false');
    expect(pills()).toContain('Attacks #play-attacks');
  });
});
