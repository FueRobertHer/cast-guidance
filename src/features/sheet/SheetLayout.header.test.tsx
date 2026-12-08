// @vitest-environment jsdom
// UX-004: the sheet header sticks on top of the page, so a tab's own sticky bar
// (the build page's undo bar) has to sit under it. The header publishes its
// height for that; a bar at top-0 hid behind it once the page scrolled.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isReorderMode,
  isShowSaves,
  reorderOpener,
  setReorderMode,
  setShowSaves,
} from '@/lib/playPrefs';
import { useStickyHeight } from '@/lib/useStickyHeight';
import { resetAnnouncer } from '@/stores/announcer';
import { diceTrayStore } from '@/stores/diceTray';
import { clearHpGlance, hpGlanceStore } from '@/stores/hpGlance';
import { noticeStore } from '@/stores/notices';
import { listenForAnnouncements } from '../../../tests-fixtures/announcements';
import { hpButtonLabel, OPEN_ELSEWHERE_TEXT, Component as SheetLayout } from './SheetLayout';

// The layout's own data comes from the session store and IndexedDB; a loaded
// character stands in, so the header and the tab bar are what is under test.
// Its save status and the other-tab flag are settable, for the announcement
// tests, and so are its pending choices, species, spellcasting and conditions.
const sheetState = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const initial = {
    saveStatus: 'saved',
    openElsewhere: false,
    pending: 0,
    casts: false,
    race: undefined as string | undefined,
    subrace: undefined as string | undefined,
    avatar: undefined as string | undefined,
    conditions: [] as { id: string; level?: number }[],
    // False while the sheet is still being worked out (data still coming).
    derived: true,
  };
  const state = { ...initial };
  // Bumped on every change, so the mocked hook below re-renders for any field.
  let version = 0;
  return {
    state,
    version: () => version,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    set(next: Partial<typeof state>) {
      Object.assign(state, next);
      version++;
      for (const fn of listeners) fn();
    },
    reset() {
      Object.assign(state, initial);
    },
  };
});
vi.mock('./useCharacterSheet', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useCharacterSheet: () => ({
      _version: useSyncExternalStore(sheetState.subscribe, sheetState.version),
      loadStatus: 'ready',
      missing: false,
      error: null,
      data: { status: 'ready', error: null, retry: () => undefined },
      saveStatus: useSyncExternalStore(sheetState.subscribe, () => sheetState.state.saveStatus),
      doc: {
        id: 'x',
        name: 'Hero',
        avatar: sheetState.state.avatar,
        race: sheetState.state.race === undefined ? undefined : { name: sheetState.state.race },
        subrace:
          sheetState.state.subrace === undefined ? undefined : { name: sheetState.state.subrace },
        rulesVersion: '2024',
        play: { conditions: sheetState.state.conditions },
      },
      sheet: sheetState.state.derived
        ? {
            classLabel: 'Warrior 3',
            pending: Array.from({ length: sheetState.state.pending }, (_, i) => ({ id: `p${i}` })),
            spellcasting: sheetState.state.casts ? [{ classUid: 'c' }] : [],
          }
        : null,
    }),
  };
});
const actions = vi.hoisted(() => ({
  confirmDeleteCharacter: vi.fn(async () => true),
  deleteCharacter: vi.fn(async () => undefined),
  duplicateCharacter: vi.fn(async () => ({ id: 'x-copy', name: 'Hero (copy)' })),
  exportCharacter: vi.fn(async () => undefined),
}));
vi.mock('../characters/characterActions', () => actions);
vi.mock('./useOpenElsewhere', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useOpenElsewhere: () =>
      useSyncExternalStore(sheetState.subscribe, () => sheetState.state.openElsewhere),
  };
});
vi.mock('./HistoryDrawer', () => ({
  HistoryDrawer: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="History" /> : null,
}));
vi.mock('@/features/dice/DiceTray', () => ({ DiceTray: () => null }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetAnnouncer();
  diceTrayStore.setState({ open: false, view: 'roll', returnTo: null });
  noticeStore.setState({ notice: null, seq: 0 });
  sheetState.reset();
  for (const fn of Object.values(actions)) fn.mockClear();
  setShowSaves(false);
  setReorderMode(false);
  localStorage.clear();
});

function Probe() {
  const header = useStickyHeight('--sheet-header-h');
  return <header ref={header}>Name</header>;
}

const rootVar = () => document.documentElement.style.getPropertyValue('--sheet-header-h');

describe('useStickyHeight', () => {
  it('publishes the header height for a tab bar to stick under', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(68);
    render(<Probe />);
    // On the root, where the page's scroll padding reads it too (A11Y-003).
    expect(rootVar()).toBe('68px');
  });

  it('takes it back when the header goes', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(68);
    const { unmount } = render(<Probe />);
    unmount();
    expect(rootVar()).toBe('');
  });

  it('leaves a value another bar has set since', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(68);
    const { unmount } = render(<Probe />);
    document.documentElement.style.setProperty('--sheet-header-h', '90px');
    unmount();
    expect(rootVar()).toBe('90px');
    document.documentElement.style.removeProperty('--sheet-header-h');
  });

  it('is published by the sheet layout', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(58);
    const router = createMemoryRouter(
      [{ path: '/c/:id', element: <SheetLayout />, children: [{ index: true, element: null }] }],
      { initialEntries: ['/c/x'] },
    );
    render(<RouterProvider router={router} />);
    expect(rootVar()).toBe('58px');
  });
});

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Roster</p> },
      {
        path: '/c/:id',
        element: <SheetLayout />,
        children: [
          { index: true, element: null },
          { path: 'stats', element: null },
          { path: 'spells', element: null },
          { path: 'inventory', element: null },
          { path: 'features', element: null },
          { path: 'build', element: null },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const tabBar = () => within(screen.getByRole('navigation', { name: 'Character sheet' }));
const editLink = () => screen.getByRole('link', { name: /^Edit character/ });

describe('SheetLayout tab bar (A11Y-002)', () => {
  it('marks the open tab with a pill and weight as well as colour, and only that tab', () => {
    renderAt('/c/x/stats');
    const nav = tabBar();
    const links = nav.getAllByRole('link');
    const marked = links.filter((l) => l.querySelector('[data-indicator]') !== null);
    expect(marked.map((l) => l.textContent)).toEqual(['Stats']);
    expect(marked[0]?.getAttribute('aria-current')).toBe('page');
    expect(marked[0]?.className).toContain('font-bold');
  });

  it('has a heading that focus can land on once a save conflict is resolved', () => {
    renderAt('/c/x');
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.id).toBe('sheet-title');
    expect(heading.tabIndex).toBe(-1);
  });

  it('gives the back link a full-size target', () => {
    renderAt('/c/x');
    const back = screen.getByRole('link', { name: 'Back to characters' });
    expect(back.className.split(' ')).toContain('tap');
  });
});

// A11Y-002: the save indicator is a visual. As a live region it said Unsaved,
// Saving and Saved for every HP tap; failures are the shell's to say.
describe('SheetLayout announcements (A11Y-002)', () => {
  function renderSheet() {
    const router = createMemoryRouter(
      [{ path: '/c/:id', element: <SheetLayout />, children: [{ index: true, element: null }] }],
      { initialEntries: ['/c/x'] },
    );
    render(<RouterProvider router={router} />);
  }

  it('cycles the save indicator without saying a word', () => {
    renderSheet();
    const listener = listenForAnnouncements();
    const seen: string[] = [];
    for (const status of [
      'pending',
      'saving',
      'saved',
      'pending',
      'saving',
      'error',
      'conflict',
      'saved',
    ]) {
      act(() => sheetState.set({ saveStatus: status }));
      seen.push(document.querySelector('[data-save-indicator]')?.textContent?.trim() ?? '');
    }
    listener.stop();
    // The text does change, on screen.
    expect(seen).toEqual([
      'Unsaved',
      'Saving',
      'Saved',
      'Unsaved',
      'Saving',
      'Save failed',
      'Not saved',
      'Saved',
    ]);
    expect(listener.heard).toEqual([]);
    const indicator = document.querySelector('[data-save-indicator]');
    expect(indicator?.getAttribute('aria-live')).toBeNull();
    expect(indicator?.closest('[aria-live],[role="status"],[role="alert"],output')).toBeNull();
  });

  it('says once that the character is open in another tab, from a plain banner', () => {
    renderSheet();
    const listener = listenForAnnouncements();
    act(() => sheetState.set({ openElsewhere: true }));
    // Any later render of the sheet leaves it said once.
    act(() => sheetState.set({ saveStatus: 'pending' }));
    listener.stop();
    expect(listener.heard).toEqual([OPEN_ELSEWHERE_TEXT]);
    const banner = screen.getByText(OPEN_ELSEWHERE_TEXT);
    expect(banner.closest('[aria-live],[role="status"],[role="alert"],output')).toBeNull();
  });
});

// The design system's sheet: five tabs, with Build behind the header's Edit.
describe('SheetLayout tabs (design system)', () => {
  const labels = () =>
    tabBar()
      .getAllByRole('link')
      .map((l) => l.textContent);

  it('lists the five tabs in order for a caster, with Build not among them', () => {
    sheetState.set({ casts: true });
    renderAt('/c/x');
    expect(labels()).toEqual(['Play', 'Stats', 'Spells', 'Items', 'Features']);
  });

  it('shows Spells for a character with no spellcasting, which can still add one', () => {
    renderAt('/c/x');
    expect(labels()).toEqual(['Play', 'Stats', 'Spells', 'Items', 'Features']);
  });

  it("still shows where a link straight to a non-caster's Spells landed", () => {
    renderAt('/c/x/spells');
    expect(labels()).toEqual(['Play', 'Stats', 'Spells', 'Items', 'Features']);
    expect(tabBar().getByRole('link', { name: 'Spells' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('marks no tab current on Build, and Edit instead', () => {
    renderAt('/c/x/build');
    for (const link of tabBar().getAllByRole('link')) {
      expect(link.getAttribute('aria-current'), link.textContent ?? '').toBeNull();
    }
    expect(editLink().getAttribute('aria-current')).toBe('page');
  });
});

describe('SheetLayout header (design system)', () => {
  it('opens Build from Edit, from any tab', async () => {
    const router = renderAt('/c/x/inventory');
    expect(editLink().getAttribute('href')).toBe('/c/x/build');
    expect(editLink().getAttribute('aria-current')).toBeNull();
    fireEvent.click(editLink());
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/x/build'));
  });

  it('says the pending count in Edit, on screen and in its name', () => {
    renderAt('/c/x');
    expect(editLink().textContent).toBe('Edit');
    expect(editLink().getAttribute('aria-label')).toBe('Edit character');

    act(() => sheetState.set({ pending: 2 }));
    expect(editLink().textContent).toBe('Edit2');
    expect(editLink().getAttribute('aria-label')).toBe('Edit character, 2 choices to make');

    act(() => sheetState.set({ pending: 1 }));
    expect(editLink().getAttribute('aria-label')).toBe('Edit character, 1 choice to make');
  });

  it('drops the word Edit below 640px, keeping the Pencil, the count and the name', () => {
    renderAt('/c/x');
    act(() => sheetState.set({ pending: 2 }));
    const word = within(editLink()).getByText('Edit');
    expect(word.className.split(' ')).toEqual(['hidden', 'sm:inline']);
    const pencil = editLink().querySelector('svg');
    expect(pencil).not.toBeNull();
    expect(pencil?.closest('[class~="hidden"]')).toBeNull();
    expect(within(editLink()).getByText('2').closest('[class~="hidden"]')).toBeNull();
    expect(editLink().getAttribute('aria-label')).toBe('Edit character, 2 choices to make');
  });

  it('returns from Build to the tab Edit was pressed on, a step back through history', async () => {
    const router = renderAt('/c/x/stats');
    fireEvent.click(editLink());
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/x/build'));

    const back = screen.getByRole('link', { name: 'Back to Stats' });
    expect(back.getAttribute('href')).toBe('/c/x/stats');
    fireEvent.click(back);
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/x/stats'));
    expect(router.state.historyAction).toBe('POP');
  });

  it('keeps where Build came from when Edit is pressed again on Build', async () => {
    const router = renderAt('/c/x/features');
    fireEvent.click(editLink());
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/x/build'));
    fireEvent.click(editLink());
    await waitFor(() => expect(router.state.historyAction).toBe('REPLACE'));
    expect(screen.getByRole('link', { name: 'Back to Features' })).toBeTruthy();
  });

  it('goes up to the roster from Build opened from outside the sheet', async () => {
    const router = renderAt('/c/x/build');
    fireEvent.click(screen.getByRole('link', { name: 'Back to characters' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('puts species, class and level over the save state, which never truncates', () => {
    sheetState.set({ race: 'Dwarf' });
    renderAt('/c/x');
    const indicator = document.querySelector('[data-save-indicator]');
    const caption = indicator?.parentElement;
    expect(caption?.textContent).toBe('Dwarf Warrior 3·Saved');
    expect(caption?.querySelector('.truncate')?.textContent).toBe('Dwarf Warrior 3');
    expect(indicator?.className.split(' ')).toContain('shrink-0');
  });

  it('names the species as a player says it, the subrace before the race', () => {
    sheetState.set({ race: 'Dwarf', subrace: 'Hill' });
    renderAt('/c/x');
    const caption = document.querySelector('[data-save-indicator]')?.parentElement;
    expect(caption?.querySelector('.truncate')?.textContent).toBe('Hill Dwarf Warrior 3');
  });

  it('shows a failed save in danger', () => {
    sheetState.set({ saveStatus: 'error' });
    renderAt('/c/x');
    const indicator = document.querySelector('[data-save-indicator]');
    expect(indicator?.textContent).toBe('Save failed');
    expect(indicator?.className.split(' ')).toContain('text-danger');
  });

  it('keeps the save state in place, empty and hidden, before anything is saved', () => {
    sheetState.set({ race: 'Dwarf', saveStatus: 'idle' });
    renderAt('/c/x');
    // e2e waits on this element to say a save is over, so it is never removed.
    const indicator = document.querySelector('[data-save-indicator]');
    expect(indicator).not.toBeNull();
    expect(indicator?.childNodes).toHaveLength(0);
    expect(indicator?.className.split(' ')).toContain('empty:hidden');
    expect(indicator?.parentElement?.textContent).toBe('Dwarf Warrior 3');
  });

  it('places the Dice tray button in the header on every sheet tab, not Build, with no floating dock', () => {
    for (const path of ['/c/x', '/c/x/stats', '/c/x/spells', '/c/x/inventory', '/c/x/features']) {
      renderAt(path);
      const diceButton = screen.getByRole('button', { name: 'Dice tray' });
      expect(diceButton.closest('header'), path).toBe(screen.getByRole('banner'));
      expect(document.querySelector('[data-dice-dock]'), path).toBeNull();
      cleanup();
    }
    renderAt('/c/x/build');
    expect(screen.queryByRole('button', { name: 'Dice tray' })).toBeNull();
    expect(document.querySelector('[data-dice-dock]')).toBeNull();
  });

  it('opens the dice tray on Roll from the header button and records it for focus return', () => {
    renderAt('/c/x/inventory');
    const diceButton = screen.getByRole('button', { name: 'Dice tray' });
    fireEvent.click(diceButton);
    const tray = diceTrayStore.getState();
    expect(tray.open).toBe(true);
    expect(tray.view).toBe('roll');
    expect(tray.returnTo).toBe(diceButton);
  });

  it('renders an avatar thumbnail beside the character name only for data:image/ URLs', () => {
    const avatar = 'data:image/webp;base64,UklGRh4=';
    sheetState.set({ avatar });
    renderAt('/c/x');
    const header = screen.getByRole('banner');
    const img = header.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe(avatar);
    expect(img?.getAttribute('alt')).toBe('');
    cleanup();

    sheetState.set({ avatar: 'https://example.com/pic.png' });
    renderAt('/c/x');
    expect(screen.getByRole('banner').querySelector('img')).toBeNull();
  });
});

describe('SheetLayout condition strip (design system)', () => {
  const activeList = () => screen.queryByRole('list', { name: 'Active effects' });
  const addChip = () => screen.queryByRole('button', { name: 'Add an effect' });

  it('keeps active conditions in the header on every tab, and off Build', () => {
    sheetState.set({ conditions: [{ id: 'Poisoned' }] });
    for (const path of ['/c/x', '/c/x/stats', '/c/x/inventory', '/c/x/features']) {
      renderAt(path);
      const list = activeList();
      expect(list?.closest('header'), path).toBe(screen.getByRole('banner'));
      expect(within(list as HTMLElement).getByRole('button', { name: 'Poisoned' })).toBeTruthy();
      expect(addChip(), path).not.toBeNull();
      cleanup();
    }
    renderAt('/c/x/build');
    expect(activeList()).toBeNull();
    expect(addChip()).toBeNull();
  });

  it('leaves only the add chip when nothing is active, on every tab but Build', () => {
    for (const path of ['/c/x', '/c/x/stats', '/c/x/spells', '/c/x/inventory', '/c/x/features']) {
      renderAt(path);
      expect(activeList(), path).toBeNull();
      expect(addChip()?.closest('header'), path).toBe(screen.getByRole('banner'));
      cleanup();
    }
    renderAt('/c/x/build');
    expect(addChip()).toBeNull();
  });
});

describe('SheetLayout overflow menu', () => {
  const openMenu = () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'More: history, duplicate, print, export, delete' }),
    );
    return within(screen.getByRole('menu'));
  };

  it('holds History, Duplicate, Print, Export and Delete', () => {
    renderAt('/c/x');
    const menu = openMenu();
    expect(menu.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'History',
      'Duplicate',
      'Print',
      'Export',
      'Delete',
    ]);
  });

  it('opens History from the menu', () => {
    renderAt('/c/x');
    fireEvent.click(openMenu().getByRole('menuitem', { name: 'History' }));
    expect(screen.getByRole('dialog', { name: 'History' })).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('duplicates the character on screen, notifies, and opens the copy', async () => {
    const router = renderAt('/c/x');
    fireEvent.click(openMenu().getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() =>
      expect(actions.duplicateCharacter).toHaveBeenCalledWith(expect.objectContaining({ id: 'x' })),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/c/x-copy'));
    expect(noticeStore.getState().notice?.title).toBe('Duplicated as Hero (copy)');
  });

  it('triggers window.print() from Print', () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderAt('/c/x');
    fireEvent.click(openMenu().getByRole('menuitem', { name: 'Print' }));
    expect(printSpy).toHaveBeenCalledOnce();
  });

  it('exports the character on screen', async () => {
    renderAt('/c/x');
    fireEvent.click(openMenu().getByRole('menuitem', { name: 'Export' }));
    await waitFor(() =>
      expect(actions.exportCharacter).toHaveBeenCalledWith(expect.objectContaining({ id: 'x' })),
    );
  });

  it('deletes only once confirmed, then leaves for the roster', async () => {
    const router = renderAt('/c/x/stats');
    fireEvent.click(openMenu().getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(actions.confirmDeleteCharacter).toHaveBeenCalledWith('Hero');
    await waitFor(() => expect(actions.deleteCharacter).toHaveBeenCalledWith('x'));
    // Replaced, so Back from the roster does not reopen a deleted character.
    expect(router.state.historyAction).toBe('REPLACE');
  });

  // "Saving throws on Play" and "Reorder cards": settings, so checkbox items,
  // set apart below the usual items, and only on Play, the tab they change.
  // Delete stays last, behind a separator of its own, so neither is ever
  // under it (DS SheetHeader).
  const menuItems = () =>
    [...screen.getByRole('menu').children].map((el) =>
      el.tagName === 'HR' ? '---' : `${el.getAttribute('role')}: ${el.textContent}`,
    );

  it('holds "Saving throws on Play" and "Reorder cards" checkboxes above Delete, on Play only', () => {
    renderAt('/c/x');
    const menu = openMenu();
    expect(menuItems()).toEqual([
      'menuitem: History',
      'menuitem: Duplicate',
      'menuitem: Print',
      'menuitem: Export',
      '---',
      'menuitemcheckbox: Saving throws on Play',
      'menuitemcheckbox: Reorder cards',
      '---',
      'menuitem: Delete',
    ]);
    for (const name of ['Saving throws on Play', 'Reorder cards']) {
      expect(menu.getByRole('menuitemcheckbox', { name }).getAttribute('aria-checked')).toBe(
        'false',
      );
    }
    cleanup();
    for (const path of [
      '/c/x/stats',
      '/c/x/spells',
      '/c/x/inventory',
      '/c/x/features',
      '/c/x/build',
    ]) {
      renderAt(path);
      expect(openMenu().queryByRole('menuitemcheckbox'), path).toBeNull();
      // Delete is last, set apart, on every tab.
      expect(menuItems(), path).toEqual([
        'menuitem: History',
        'menuitem: Duplicate',
        'menuitem: Print',
        'menuitem: Export',
        '---',
        'menuitem: Delete',
      ]);
      cleanup();
    }
  });

  // Before the sheet is worked out Play shows no cards, or a data problem in
  // their place, so a mode that moves them is not offered yet.
  it('offers "Reorder cards" only once the sheet is worked out', () => {
    sheetState.set({ derived: false });
    renderAt('/c/x');
    openMenu();
    expect(menuItems()).toEqual([
      'menuitem: History',
      'menuitem: Duplicate',
      'menuitem: Print',
      'menuitem: Export',
      '---',
      'menuitemcheckbox: Saving throws on Play',
      '---',
      'menuitem: Delete',
    ]);
    act(() => sheetState.set({ derived: true }));
    expect(menuItems()).toContain('menuitemcheckbox: Reorder cards');
  });

  it('turns the strip on and off from the menu, and says so', () => {
    renderAt('/c/x');
    let heard = listenForAnnouncements();
    fireEvent.click(openMenu().getByRole('menuitemcheckbox', { name: 'Saving throws on Play' }));
    expect(isShowSaves()).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
    heard.stop();
    expect(heard.heard).toEqual(['Saving throws shown on Play']);
    // A fresh announcer, so its throttle does not hold the second line back.
    resetAnnouncer();
    heard = listenForAnnouncements();
    const box = openMenu().getByRole('menuitemcheckbox', { name: 'Saving throws on Play' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(box);
    expect(isShowSaves()).toBe(false);
    heard.stop();
    expect(heard.heard).toEqual(['Saving throws hidden from Play']);
  });

  // Plan PR 17: reorder mode, which the Play tab draws and ends; here, with
  // no tab under the layout, only the switch and what it says.
  it('turns reorder mode on and off from the menu, and says so', () => {
    renderAt('/c/x');
    const button = screen.getByRole('button', {
      name: 'More: history, duplicate, print, export, delete',
    });
    let heard = listenForAnnouncements();
    fireEvent.click(openMenu().getByRole('menuitemcheckbox', { name: 'Reorder cards' }));
    expect(isReorderMode()).toBe(true);
    // Done in the Play tab gives focus back to the menu's button.
    expect(reorderOpener()).toBe(button);
    expect(screen.queryByRole('menu')).toBeNull();
    heard.stop();
    expect(heard.heard).toEqual(["Move buttons shown on Play's cards"]);
    resetAnnouncer();
    heard = listenForAnnouncements();
    const box = openMenu().getByRole('menuitemcheckbox', { name: 'Reorder cards' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(box);
    expect(isReorderMode()).toBe(false);
    expect(reorderOpener()).toBeNull();
    heard.stop();
    expect(heard.heard).toEqual(["Move buttons hidden from Play's cards"]);
  });

  it('keeps the character when the delete is cancelled', async () => {
    actions.confirmDeleteCharacter.mockResolvedValueOnce(false);
    const router = renderAt('/c/x');
    fireEvent.click(openMenu().getByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => expect(actions.confirmDeleteCharacter).toHaveBeenCalled());
    expect(actions.deleteCharacter).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/c/x');
  });
});

// Play tab round 2, PR 20: the HP card in brief while it is out of view. The
// tabs render nothing here, so the store stands in for the Play tab.
describe('SheetLayout HP button (DS SheetHeader)', () => {
  afterEach(() => {
    act(() => clearHpGlance());
    vi.unstubAllGlobals();
  });

  const hpButton = () => screen.queryByRole('button', { name: /^HP \d+ of \d+/ });
  /** The Play tab's numbers, published with the card out of view. */
  function scrolledPast(hp = { current: 112, max: 142, temp: 0 }) {
    const open = vi.fn();
    act(() => hpGlanceStore.setState({ hp, offscreen: true, open }));
    return open;
  }
  /** A window from `sm` up, as matchMedia says. */
  function wideWindow() {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(min-width: 40rem)',
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
  }

  it('names what it shows, then what it does', () => {
    expect(hpButtonLabel({ current: 112, max: 142, temp: 0 })).toBe('HP 112 of 142, change');
    expect(hpButtonLabel({ current: 0, max: 31, temp: 5 })).toBe(
      'HP 0 of 31, plus 5 temporary, change',
    );
  });

  it('shows on Play while the card is out of view, and opens the HP sheet from itself', () => {
    renderAt('/c/x');
    expect(hpButton()).toBeNull();
    const open = scrolledPast();
    const button = hpButton() as HTMLElement;
    expect(button.getAttribute('aria-label')).toBe('HP 112 of 142, change');
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    expect(button.textContent).toBe('112/ 142');
    fireEvent.click(button);
    expect(open).toHaveBeenCalledWith(button);
    // Any of the card back in view, and it goes.
    act(() => hpGlanceStore.setState({ offscreen: false }));
    expect(hpButton()).toBeNull();
  });

  it('needs the numbers and the way into the sheet, which only the Play tab gives', () => {
    renderAt('/c/x');
    act(() => hpGlanceStore.setState({ offscreen: true }));
    expect(hpButton()).toBeNull();
    act(() =>
      hpGlanceStore.setState({ hp: { current: 5, max: 9, temp: 0 }, offscreen: true, open: null }),
    );
    expect(hpButton()).toBeNull();
  });

  it('is on Play alone', () => {
    for (const path of ['/c/x/stats', '/c/x/spells', '/c/x/inventory', '/c/x/features']) {
      renderAt(path);
      scrolledPast();
      expect(hpButton(), path).toBeNull();
      cleanup();
    }
    renderAt('/c/x/build');
    scrolledPast();
    expect(hpButton()).toBeNull();
  });

  it("leads the condition strip's row below sm, outside its list", () => {
    sheetState.set({ conditions: [{ id: 'Poisoned' }] });
    renderAt('/c/x');
    scrolledPast();
    const button = hpButton() as HTMLElement;
    const list = screen.getByRole('list', { name: 'Active effects' });
    expect(list.contains(button)).toBe(false);
    expect(button.nextElementSibling?.contains(list)).toBe(true);
    // Not among the header's own buttons.
    const dice = screen.getByRole('button', { name: 'Dice tray' });
    expect(dice.parentElement?.contains(button)).toBe(false);
    // The strip's row is a container: the button gives way to the end in rem.
    expect(button.parentElement?.className.split(' ')).toContain('@container');
    expect(button.className.split(' ')).toContain('@min-[12.25rem]:flex');
  });

  it("leads the header's buttons from sm, before Dice, with everything it shows", () => {
    wideWindow();
    renderAt('/c/x');
    scrolledPast({ current: 112, max: 142, temp: 5 });
    const button = hpButton() as HTMLElement;
    expect(button.nextElementSibling).toBe(screen.getByRole('button', { name: 'Dice tray' }));
    expect(button.closest('header')).toBe(screen.getByRole('banner'));
    // And not also at the strip's start.
    expect(screen.getAllByRole('button', { name: /^HP / })).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'Add an effect' }).parentElement?.className.split(' '),
    ).not.toContain('@container');
    // Nothing gives way in the header: no container queries on its parts.
    expect(button.outerHTML).not.toContain('@min-');
    expect(button.textContent).toBe('112/ 142+5');
  });

  it('says temp HP, and reads current HP in danger at 0, as the card does', () => {
    renderAt('/c/x');
    scrolledPast({ current: 0, max: 31, temp: 5 });
    const button = hpButton() as HTMLElement;
    expect(button.getAttribute('aria-label')).toBe('HP 0 of 31, plus 5 temporary, change');
    const [now, , temp] = [...(button.firstElementChild?.children ?? [])];
    expect(now?.textContent).toBe('0');
    expect(now?.className.split(' ')).toContain('text-danger');
    expect(temp?.textContent).toBe('+5');
    expect(temp?.className.split(' ')).toContain('text-ward');
  });

  it('stays while it holds focus, so a scroll back to the card never drops it', () => {
    renderAt('/c/x');
    scrolledPast();
    const button = hpButton() as HTMLElement;
    act(() => button.focus());
    act(() => hpGlanceStore.setState({ offscreen: false }));
    expect(hpButton()).toBe(button);
    expect(document.activeElement).toBe(button);
    act(() => button.blur());
    expect(hpButton()).toBeNull();
  });

  it('lets go when it goes while focused, as a tab change takes it with no blur', async () => {
    const router = renderAt('/c/x');
    scrolledPast();
    act(() => (hpButton() as HTMLElement).focus());
    await act(() => router.navigate('/c/x/stats'));
    expect(hpButton()).toBeNull();
    // Back on Play with the card in view: nothing holds it there.
    act(() => hpGlanceStore.setState({ offscreen: false }));
    await act(() => router.navigate('/c/x'));
    expect(hpButton()).toBeNull();
  });
});
