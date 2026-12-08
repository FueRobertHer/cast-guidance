// @vitest-environment jsdom
// The saving throws on Play (DS SaveStrip, PR 6): off until the player turns
// it on, from Stats' "Show on Play" or the strip's own Hide, and the very
// chips Stats has, so a save rolled from either is the same roll.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { isShowSaves, setShowSaves } from '@/lib/playPrefs';
import { setQuickRoll } from '@/lib/quickRoll';
import { resetAnnouncer } from '@/stores/announcer';
import { cancelHeld, heldRollStore } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { listenForAnnouncements } from '../../../../tests-fixtures/announcements';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';
import { Component as PlayTab } from './PlayTab';
import { Component as StatsTab } from './StatsTab';

vi.mock('@/data5e/hooks', () => ({
  useRegistry: () => makeTestContext(),
  useRegistryRefreshing: () => false,
  useTypePacks: () => ({
    status: 'ready',
    error: null,
    offline: false,
    retry: () => undefined,
    repair: () => undefined,
  }),
}));
vi.mock('@/ui/dialogs', () => ({
  askChoice: () => Promise.resolve(null),
  askConfirm: () => Promise.resolve(false),
  askText: () => Promise.resolve(null),
}));

beforeAll(() => {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    }) as MediaQueryList;
});

beforeEach(() => {
  localStorage.clear();
  setShowSaves(false);
  setQuickRoll(false);
  cancelHeld();
  rollLogStore.getState().clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetAnnouncer();
  setShowSaves(false);
  setQuickRoll(false);
  cancelHeld();
  rollLogStore.getState().clear();
});

/**
 * A level 3 warrior blessed (a d4 on saves) inside an Aura of Protection (+3
 * to every save), on Play at `/` and Stats at `/stats`, one character for
 * both.
 */
function renderSheet(path: '/' | '/stats', mutate?: (doc: CharacterDoc) => void) {
  const doc = newCharacterDoc('s1', 'Hero', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 14, dex: 12, con: 14, int: 10, wis: 12, cha: 10 };
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] }];
  doc.play.activeEffects = [
    {
      id: 'bless',
      name: 'Bless',
      parts: [{ kind: 'rollDie', dice: '1d4', on: { rolls: ['attack', 'save'] } }],
    },
    { id: 'aura', name: 'Aura of Protection', parts: [{ kind: 'saveBonus', amount: 3 }] },
  ];
  mutate?.(doc);
  const ctx = makeTestContext();
  const sheet = deriveSheet(doc, ctx);
  doc.play.currentHp = sheet.maxHp.value;
  doc.play.hpInitialized = true;
  const built = deriveSheet(doc, ctx, { active: false });
  const context = {
    doc,
    sheet,
    built,
    update: () => undefined,
    loadStatus: 'ready',
    missing: false,
  } as unknown as CharacterSheetState;
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Outlet context={context} />,
        children: [
          { index: true, element: <PlayTab /> },
          { path: 'stats', element: <StatsTab /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const savesHeading = () => screen.queryByRole('heading', { name: 'Saving throws' });
const wisSave = () =>
  screen.getByRole('button', { name: /^WIS \+4, raised by Aura of Protection/ });

describe('the saving throws on Play', () => {
  it('are off until the player turns them on', () => {
    renderSheet('/');
    expect(isShowSaves()).toBe(false);
    expect(savesHeading()).toBeNull();
  });

  it("go on from Stats' Show on Play, under the stat strip and before Inspiration", async () => {
    const router = renderSheet('/stats');
    const box = screen.getByRole('checkbox', { name: 'Show on Play' });
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
    expect(isShowSaves()).toBe(true);
    expect((box as HTMLInputElement).checked).toBe(true);

    await act(() => router.navigate('/'));
    const heading = savesHeading();
    expect(heading).not.toBeNull();
    const strip = heading?.closest('section') as HTMLElement;
    expect([...strip.querySelectorAll('button')].map((b) => b.textContent?.slice(0, 3))).toEqual([
      'Hid',
      'STR',
      'DEX',
      'CON',
      'INT',
      'WIS',
      'CHA',
    ]);
    const initiative = screen.getByRole('button', { name: /Initiative/ });
    const inspiration = screen.getByRole('button', { name: 'Inspiration' });
    expect(
      initiative.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      strip.compareDocumentPosition(inspiration) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('Hide takes them off for every character, hands focus on and says so', async () => {
    setShowSaves(true);
    const router = renderSheet('/');
    const heard = listenForAnnouncements();
    const hide = screen.getByRole('button', { name: 'Hide saving throws' });
    hide.focus();
    fireEvent.click(hide);
    heard.stop();
    expect(isShowSaves()).toBe(false);
    expect(savesHeading()).toBeNull();
    // On to the next card's first control, not dropped to the page.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Inspiration' }));
    expect(heard.heard).toEqual(['Saving throws hidden from Play']);

    await act(() => router.navigate('/stats'));
    expect(
      (screen.getByRole('checkbox', { name: 'Show on Play' }) as HTMLInputElement).checked,
    ).toBe(false);
  });

  it("say what a condition does to saves, and Play's Ignore once spends on the next save", () => {
    setQuickRoll(true);
    setShowSaves(true);
    renderSheet('/', (doc) => {
      // Disadvantage on DEX saves, and on attacks: two cues, one per group.
      doc.play.conditions = [{ id: 'Restrained' }];
    });
    const strip = savesHeading()?.closest('section') as HTMLElement;
    const ignore = within(strip).getByRole('button', {
      name: 'Ignore once: your next save without these effects',
    });
    const dex = within(strip).getByRole('button', { name: /^DEX / });
    const lastMode = () => rollLogStore.getState().rolls[0]?.meta?.advantage;
    fireEvent.click(dex);
    expect(lastMode()).toBe('dis');
    fireEvent.click(ignore);
    expect(ignore.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(dex);
    expect(lastMode()).toBeUndefined();
    // Spent by that roll: the next one has the condition back.
    expect(ignore.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(dex);
    expect(lastMode()).toBe('dis');
  });

  // The plan's test of done: Bless and Aura of Protection reach a save rolled
  // from the strip just as one rolled from Stats.
  it('roll the same save as Stats, Bless and Aura of Protection included', async () => {
    setQuickRoll(true);
    setShowSaves(true);
    // Every die lands on the same face, so two rolls of one save match.
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf.fill(9);
      return buf;
    });
    const router = renderSheet('/stats');
    fireEvent.click(wisSave());
    expect(heldRollStore.getState().held).toBeNull();
    const fromStats = rollLogStore.getState().rolls[0];

    await act(() => router.navigate('/'));
    fireEvent.click(wisSave());
    const fromPlay = rollLogStore.getState().rolls[0];

    expect(rollLogStore.getState().rolls).toHaveLength(2);
    const { id: _a, at: _b, ...stats } = fromStats ?? { id: '', at: 0 };
    const { id: _c, at: _d, ...play } = fromPlay ?? { id: '', at: 0 };
    expect(play).toEqual(stats);
    // And it is the save with both in it: +1 for WIS and +3 for the aura on
    // the d20, Bless's d4 rolled in.
    expect(stats).toMatchObject({ label: 'WIS save' });
    expect(JSON.stringify(stats)).toContain('+4');
    expect((stats as { terms: { sides?: number }[] }).terms.some((t) => t.sides === 4)).toBe(true);
  });
});

// Play tab round 2, PR 13 (DS SaveStrip): six across where they fit, the
// modifier a die's number, and the dice each save rolls in on the card.
describe("the saving throws' compact strip and save dice", () => {
  const strip = () => savesHeading()?.closest('section') as HTMLElement;
  const saveChips = () =>
    within(strip())
      .getAllByRole('button')
      .filter((b) => /^(STR|DEX|CON|INT|WIS|CHA) /.test(b.textContent ?? ''));
  const diceCue = () => within(strip()).queryByRole('list', { name: 'Dice on every save' });

  it("are six across on Play from 22rem, Stats' grid on Stats, the modifier in roll on both", async () => {
    setShowSaves(true);
    const router = renderSheet('/');
    const chips = saveChips();
    expect(chips).toHaveLength(6);
    const grid = chips[0]?.parentElement as HTMLElement;
    // Narrower, Stats' rem grid, which drops to two across and one with large text.
    expect(grid.className.split(' ')).toEqual(
      expect.arrayContaining([
        'grid-cols-[repeat(auto-fit,minmax(max(5.75rem,(100%_-_1rem)/3),1fr))]',
        'gap-2',
        '@min-[22rem]:grid-cols-6',
      ]),
    );
    for (const chip of chips) {
      expect(chip.classList.contains('cx-save-compact')).toBe(true);
      const bonus = chip.querySelector('.font-bold') as HTMLElement;
      expect(bonus.className.split(' ')).toEqual(
        expect.arrayContaining(['cx-ink', 'text-roll', 'tabular-nums']),
      );
    }

    await act(() => router.navigate('/stats'));
    const onStats = saveChips();
    expect(onStats).toHaveLength(6);
    for (const chip of onStats) {
      expect(chip.classList.contains('cx-save-compact')).toBe(false);
      expect(chip.querySelector('.font-bold')?.classList.contains('text-roll')).toBe(true);
    }
    expect(onStats[0]?.parentElement?.className).not.toContain('@min-[22rem]:grid-cols-6');
  });

  it('show Bless once under the heading, and ring and name it on every save', () => {
    setShowSaves(true);
    renderSheet('/');
    const cue = diceCue();
    expect(cue?.textContent).toBe('+d4 Bless');
    expect(within(cue as HTMLElement).queryAllByRole('button')).toEqual([]);
    // Under the heading, before the chips.
    const heading = savesHeading() as HTMLElement;
    expect(heading.compareDocumentPosition(cue as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(
      (cue as Node).compareDocumentPosition(saveChips()[0] as Node) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // After the aura's bonus, so "raised by Aura of Protection" still leads.
    expect(screen.getByRole('button', { name: 'WIS +4, raised by Aura of Protection, Bless' }));
    for (const chip of saveChips()) {
      expect(chip.textContent).toMatch(/, raised by Aura of Protection, Bless$/);
      expect(chip.querySelector('.cx-lifted')).not.toBeNull();
    }
  });

  it('show a die that reaches some saves on those chips alone', () => {
    setShowSaves(true);
    renderSheet('/', (doc) => {
      doc.play.activeEffects = [
        {
          id: 'ward',
          name: 'Dex Ward',
          parts: [{ kind: 'rollDie', dice: '1d6', on: { rolls: ['save'], abilities: ['dex'] } }],
        },
      ];
    });
    expect(diceCue()).toBeNull();
    const [str, dex] = saveChips();
    expect(dex?.textContent).toBe('DEX +1, raised by Dex Ward');
    expect(dex?.querySelector('.cx-lifted')).not.toBeNull();
    expect(str?.textContent).toBe('STR +4');
    expect(str?.querySelector('.cx-lifted')).toBeNull();
  });

  it('wear one edge, green first, on a save a condition lowered and a die in play raised', () => {
    setShowSaves(true);
    renderSheet('/', (doc) => {
      doc.play.activeEffects = [
        {
          id: 'bless',
          name: 'Bless',
          parts: [{ kind: 'rollDie', dice: '1d4', on: { rolls: ['attack', 'save'] } }],
        },
        { id: 'weak', name: 'Weakened', parts: [{ kind: 'saveBonus', amount: -2 }] },
      ];
    });
    for (const chip of saveChips()) {
      expect(chip.textContent).toMatch(/, raised by Bless$/);
      expect(chip.querySelector('.cx-lifted')).not.toBeNull();
      expect(chip.querySelector('.fx-down')).toBeNull();
    }
    // Without the die, the same save wears the red edge and names what lowered it.
    cleanup();
    renderSheet('/', (doc) => {
      doc.play.activeEffects = [
        { id: 'weak', name: 'Weakened', parts: [{ kind: 'saveBonus', amount: -2 }] },
      ];
    });
    const [str] = saveChips();
    expect(str?.textContent).toBe('STR +2, lowered by Weakened');
    expect(str?.querySelector('.fx-down')).not.toBeNull();
  });

  it('show each like die as often as every save rolls it', () => {
    setShowSaves(true);
    renderSheet('/', (doc) => {
      doc.play.activeEffects = [
        {
          id: 'twin',
          name: 'Twin Ward',
          parts: [
            { kind: 'rollDie', dice: '1d4', on: { rolls: ['save'] } },
            { kind: 'rollDie', dice: '1d4', on: { rolls: ['save'] } },
          ],
        },
      ];
    });
    const cue = diceCue() as HTMLElement;
    expect(
      within(cue)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['+d4 Twin Ward', '+d4 Twin Ward']);
    // Named once on each chip.
    expect(saveChips()[0]?.textContent).toBe('STR +4, raised by Twin Ward');
  });

  it('put a die from the build in the cue line alone: it rings and names no save', () => {
    setShowSaves(true);
    renderSheet('/', (doc) => {
      doc.play.activeEffects = [];
      doc.customEffects = [
        {
          kind: 'rollDie',
          dice: '1d4',
          on: { rolls: ['save'] },
          origin: { type: 'custom', label: 'Lucky Charm', uid: 'charm' },
        },
      ];
    });
    expect(diceCue()?.textContent).toBe('+d4 Lucky Charm');
    for (const chip of saveChips()) {
      expect(chip.textContent).not.toContain('raised by');
      expect(chip.querySelector('.cx-lifted')).toBeNull();
    }
  });
});
