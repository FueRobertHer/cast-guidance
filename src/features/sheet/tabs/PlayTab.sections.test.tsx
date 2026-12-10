// @vitest-environment jsdom
// Play's second column folds card by card (DS-001 PlaySection; plan PR 10):
// each card's heading is a button that folds it, and a folded card says what
// is left in its heading. The fold is kept per character on this device, and a
// card with nothing in it is not drawn at all. In reorder mode (plan PR 17)
// each card moves up or down, and its place is kept per character too.
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isReorderMode, sectionOrder, setReorderMode } from '@/lib/playPrefs';
import { resetAnnouncer } from '@/stores/announcer';
import { listenForAnnouncements } from '../../../../tests-fixtures/announcements';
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

// A spell pack whose download failed, for the reorder tests' spell problem:
// the real hook runs either way, so the hooks keep their order.
const packs = vi.hoisted(() => ({ spellFails: false }));
vi.mock('@/data5e/hooks', async (importActual) => {
  const actual = await importActual<typeof import('@/data5e/hooks')>();
  return {
    ...actual,
    useTypePacks: (...args: Parameters<typeof actual.useTypePacks>) => {
      const real = actual.useTypePacks(...args);
      return packs.spellFails && args[0] === 'spell'
        ? { ...real, status: 'error' as const, error: 'test failure', offline: false }
        : real;
    },
  };
});

vi.setConfig({ testTimeout: HARNESS_TIMEOUT });

afterEach(() => {
  packs.spellFails = false;
  return resetSheetHarness();
});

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

describe("reordering Play's cards", () => {
  // jsdom lays nothing out and has no scrollIntoView.
  const scroll = vi.fn();
  beforeEach(() => {
    scroll.mockClear();
    Element.prototype.scrollIntoView = scroll;
    // The announcer's keys outlive a test: without this, a key the last test
    // used is still inside its second, and this test's line comes late.
    resetAnnouncer();
  });

  const menuButton = () =>
    screen.getByRole('button', { name: 'More: history, duplicate, print, export, delete' });
  const startReorder = async () => {
    fireEvent.click(menuButton());
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reorder cards' }));
    const heading = await screen.findByRole('heading', { name: 'Reorder cards' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    return heading;
  };
  const move = (name: string) => {
    const button = screen.getByRole('button', { name });
    fireEvent.click(button);
    return button;
  };
  const pills = () =>
    within(screen.getByRole('navigation', { name: 'Jump to section' }))
      .getAllByRole('link')
      .map((a) => a.textContent);

  it('starts from the menu, the banner in view and its heading focused, with a pair of moves on each card', async () => {
    await renderSheet(blade());
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
    const heading = await startReorder();
    expect(isReorderMode()).toBe(true);
    // The banner scrolls to the top, not the heading alone.
    expect(scroll.mock.contexts.at(-1)).toBe(heading.parentElement);
    expect(heading.parentElement?.textContent).toMatch(/Move a card up or down/);
    // Each card's pair; the ends' buttons stay focusable.
    expect(
      screen.getAllByRole('button', { name: /^Move / }).map((b) => {
        const off = b.getAttribute('aria-disabled') === 'true';
        return `${b.getAttribute('aria-label')}${off ? ' (at the end)' : ''}`;
      }),
    ).toEqual([
      'Move Resources up (at the end)',
      'Move Resources down',
      'Move Attacks up',
      'Move Attacks down',
      'Move Keep in mind up',
      'Move Keep in mind down',
      'Move Sorcerer spellcasting up',
      'Move Sorcerer spellcasting down (at the end)',
    ]);
    // After the badges, at the end of the heading's row.
    const row = screen
      .getByRole('button', { name: 'Sorcerer spellcasting' })
      .closest('h2')?.parentElement;
    expect(row?.contains(screen.getByText('Save DC'))).toBe(true);
    expect(row?.lastElementChild?.hasAttribute('data-play-move')).toBe(true);
    // Not a part of the page the jump strip lists.
    expect(heading.closest('section')).toBeNull();
    expect(pills()).toEqual(['HP', 'Resources', 'Attacks', 'Keep in mind', 'Spells', 'Rests']);
  });

  it('moves Spellcasting above Attacks, keeping focus, the card itself and the pills in step', async () => {
    const { doc } = await renderSheet(blade());
    await startReorder();
    const card = document.getElementById('play-spellcasting');
    const heard = listenForAnnouncements();
    const up = move('Move Sorcerer spellcasting up');
    expect(folds()).toEqual(['Resources', 'Attacks', 'Sorcerer spellcasting', 'Keep in mind']);
    expect(document.activeElement).toBe(up);
    move('Move Sorcerer spellcasting up');
    expect(folds()).toEqual(['Resources', 'Sorcerer spellcasting', 'Attacks', 'Keep in mind']);
    expect(document.activeElement).toBe(up);
    // Each move is said, the second once the announcer's second for the key
    // is up (THROTTLE_MS).
    await waitFor(
      () =>
        expect(heard.heard).toEqual([
          'Moved Sorcerer spellcasting up',
          'Moved Sorcerer spellcasting up',
        ]),
      { timeout: 2000 },
    );
    heard.stop();
    // Kept whole, the card not drawn (Actions) where it was.
    expect(sectionOrder(doc.id)).toEqual([
      'resources',
      'spellcasting',
      'actions',
      'attacks',
      'combat-options',
      'granted-spells',
    ]);
    // The card was moved, not drawn afresh, so what it holds (a spell
    // filter's choice) is as it was.
    expect(document.getElementById('play-spellcasting')).toBe(card);
    // The jump strip follows.
    await waitFor(() =>
      expect(pills()).toEqual(['HP', 'Resources', 'Spells', 'Attacks', 'Keep in mind', 'Rests']),
    );
  });

  it('hands focus to the other button at an end, where a press does nothing', async () => {
    await renderSheet(blade());
    await startReorder();
    const up = move('Move Attacks up');
    expect(folds()[0]).toBe('Attacks');
    // At the top now: focus goes to its Move down.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Attacks down' }));
    expect(up.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(up);
    expect(folds()[0]).toBe('Attacks');
  });

  it('skips a card with nothing in it, which keeps its place', async () => {
    // A Mage 1: Attacks and Spellcasting, and no Keep in mind or Actions.
    const doc = testCharacter('Plain', [classEntry('Mage', 1)], { int: 16 });
    await renderSheet(doc);
    await startReorder();
    expect(screen.queryByRole('button', { name: /^Move Keep in mind/ })).toBeNull();
    move('Move Mage spellcasting up');
    expect(folds()).toEqual(['Mage spellcasting', 'Attacks']);
    expect(sectionOrder(doc.id)).toEqual([
      'resources',
      'spellcasting',
      'actions',
      'combat-options',
      'attacks',
      'granted-spells',
    ]);
  });

  it('puts the usual order back on Reset, and gives focus back to the menu on Done', async () => {
    const { doc } = await renderSheet(blade());
    await startReorder();
    move('Move Sorcerer spellcasting up');
    const heard = listenForAnnouncements();
    const reset = screen.getByRole('button', { name: 'Reset order' });
    // A click focuses a button in a browser; fireEvent does not.
    reset.focus();
    fireEvent.click(reset);
    expect(folds()).toEqual(['Resources', 'Attacks', 'Keep in mind', 'Sorcerer spellcasting']);
    expect(sectionOrder(doc.id)[3]).toBe('combat-options');
    expect(document.activeElement).toBe(reset);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(isReorderMode()).toBe(false);
    expect(screen.queryByRole('heading', { name: 'Reorder cards' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
    expect(document.activeElement).toBe(menuButton());
    // Done's line shares the menu's key, so it can wait out the second the
    // announcer gives each key (THROTTLE_MS) after the mode's start was said.
    await waitFor(
      () =>
        expect(heard.heard).toEqual([
          'Cards back in their usual order',
          "Move buttons hidden from Play's cards",
        ]),
      { timeout: 2000 },
    );
    heard.stop();
  });

  it('keeps the order through a reload, and never the mode', async () => {
    const doc = blade();
    const sheet = await renderSheet(doc);
    await startReorder();
    move('Move Keep in mind up');
    await sheet.tab('Stats');
    expect(isReorderMode()).toBe(false);
    cleanup();

    await renderSheet(doc);
    expect(folds()).toEqual(['Resources', 'Keep in mind', 'Attacks', 'Sorcerer spellcasting']);
    expect(screen.queryByRole('heading', { name: 'Reorder cards' })).toBeNull();
  });

  it('says there is nothing to reorder with one card', async () => {
    // A classless character: Attacks (its unarmed strike) and nothing else.
    await renderSheet(testCharacter('Lone', [], { str: 12 }));
    expect(folds()).toEqual(['Attacks']);
    const heading = await startReorder();
    expect(heading.parentElement?.textContent).toMatch(
      /With only one card here, there is nothing to reorder\./,
    );
    expect(screen.queryByRole('button', { name: 'Reset order' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    // Nowhere to go, so no Move buttons: two controls that could do nothing.
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
  });

  it('ends a mode left on before Play opens', async () => {
    // The character is loaded before Play opens, as when a data problem stood
    // in Play's place. This pins the outcome, not the line: under StrictMode
    // the rehearsed unmount's cleanup turns the mode off as well.
    const sheet = await renderSheet(blade());
    await sheet.tab('Stats');
    act(() => setReorderMode(true));
    await sheet.tab('Play');
    await screen.findByRole('button', { name: 'Attacks' });
    expect(isReorderMode()).toBe(false);
    expect(screen.queryByRole('heading', { name: 'Reorder cards' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
  });

  it('says a missing spell pack just above the spell card, wherever it moves', async () => {
    packs.spellFails = true;
    const doc = blade();
    const bolt = { name: 'Searing Bolt', source: 'TST' };
    doc.spellcasting = {
      'sorcerer|tst': { known: [bolt, { name: 'Lost Bolt', source: 'TST' }], prepared: [bolt] },
    };
    await renderSheet(doc);
    // The problem is a child of the second column, as each card's section is.
    const problem = () =>
      screen.getByText(/spell details/i).closest('[data-play-other] > *') as Element | null;
    const spells = () => document.getElementById('play-spellcasting');
    await waitFor(() => expect(problem()?.nextElementSibling).toBe(spells()));
    await startReorder();
    move('Move Sorcerer spellcasting up');
    move('Move Sorcerer spellcasting up');
    expect(folds()).toEqual(['Resources', 'Sorcerer spellcasting', 'Attacks', 'Keep in mind']);
    expect(problem()?.nextElementSibling).toBe(spells());
  });
});
