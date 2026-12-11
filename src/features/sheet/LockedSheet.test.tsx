// @vitest-environment jsdom
import 'fake-indexeddb/auto';
// A character built on content the free rules leave out opens to a locked
// card: what it uses, that nothing is lost, and the two ways on. In place of
// the sheet, so nothing on it can change the character.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SCOPE_KEY, readContentScope } from '@/data5e/contentScopeSetting';
import { db } from '@/db/db';
import { DialogHost, loadDialogFrame } from '@/ui/dialogs';
import { LockedSheet, lockedSheetText } from './LockedSheet';
import { Component as SheetLayout } from './SheetLayout';
import type { CharacterSheetState } from './useCharacterSheet';

const sheetState = vi.hoisted(() => ({ current: {} as Partial<CharacterSheetState> }));
const exported = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('./useCharacterSheet', () => ({ useCharacterSheet: () => sheetState.current }));
vi.mock('./useOpenElsewhere', () => ({ useOpenElsewhere: () => false }));
vi.mock('./HistoryDrawer', () => ({ HistoryDrawer: () => null }));
vi.mock('@/features/dice/DiceTray', () => ({ DiceTray: () => null }));
vi.mock('../characters/characterActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../characters/characterActions')>()),
  exportCharacter: exported,
}));

// jsdom has no matchMedia and the drawer asks for one on mount.
beforeAll(async () => {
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
  await loadDialogFrame();
});

beforeEach(async () => {
  await db.settings.clear();
  await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'srd' } });
  exported.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NAMES = ['Bladesinging', 'Mark of Warding Dwarf', 'alert'];

function renderCard(onExport = vi.fn()) {
  render(
    <MemoryRouter>
      <LockedSheet name="Wren" names={NAMES} onExport={onExport} />
      <DialogHost />
    </MemoryRouter>,
  );
  return onExport;
}

describe('the locked card', () => {
  it('says what the character uses outside the free rules, readably, and that nothing is lost', () => {
    renderCard();
    expect(screen.getByRole('heading', { level: 1, name: 'Wren' })).toBeTruthy();
    const card = screen.getByRole('region', { name: lockedSheetText(NAMES) });
    expect(card.textContent).toContain(
      'This character uses content outside the free rules: Bladesinging, Mark of Warding Dwarf, Alert. Nothing is lost. Turn on all game data to open it.',
    );
    expect(screen.getByRole('link', { name: 'Back to characters' }).getAttribute('href')).toBe('/');
  });

  it('asks before turning all game data on, as Settings does, and Not now keeps the free rules', async () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on all game data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Turn on all game data?' });
    expect(dialog.textContent).toContain('Only turn it on for books you own.');
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await readContentScope()).scope).toBe('srd');
  });

  it('turns all game data on once confirmed', async () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on all game data' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    await waitFor(async () => expect((await readContentScope()).scope).toBe('full'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when the choice cannot be stored', async () => {
    renderCard();
    vi.spyOn(db.settings, 'put').mockRejectedValueOnce(new Error('disk said no'));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on all game data' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not change it: disk said no',
    );
    expect((await readContentScope()).scope).toBe('srd');
  });

  it('exports the character', () => {
    const onExport = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(onExport).toHaveBeenCalledOnce();
  });
});

describe('a locked character on the sheet route', () => {
  const doc = {
    id: 'w',
    name: 'Wren',
    rulesVersion: '2024',
    play: { conditions: [] },
  } as unknown as CharacterSheetState['doc'];

  function renderLocked() {
    const update = vi.fn();
    sheetState.current = {
      loadStatus: 'ready',
      missing: false,
      error: null,
      saveStatus: 'idle',
      doc,
      sheet: null,
      locked: NAMES,
      data: { status: 'ready' } as CharacterSheetState['data'],
      update,
    };
    const router = createMemoryRouter(
      [
        {
          path: '/c/:id',
          element: <SheetLayout />,
          children: [{ index: true, element: <p>tab content</p> }],
        },
      ],
      { initialEntries: ['/c/w'] },
    );
    render(<RouterProvider router={router} />);
    return update;
  }

  it('shows the card alone: no tab, no Edit, no menu, nothing that saves', () => {
    const update = renderLocked();
    expect(screen.getByText(lockedSheetText(NAMES))).toBeTruthy();
    expect(screen.queryByText('tab content')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Character sheet' })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Edit character/ })).toBeNull();
    expect(document.querySelector('[aria-haspopup="menu"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dice tray' })).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('exports the character as stored', () => {
    renderLocked();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(exported).toHaveBeenCalledWith(doc);
  });
});
