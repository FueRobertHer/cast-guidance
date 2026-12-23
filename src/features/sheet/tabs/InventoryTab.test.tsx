// @vitest-environment jsdom
// A phone reported item search as broken. Magic items come from the items-full
// pack, which the background drain fetches after essentials, so the picker can
// open before they exist. It rendered an empty list with no explanation, which
// is indistinguishable from a broken feature.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { focusSheetOnTouch } from '@/ui/sheet';
import { namelessControls } from '../../../../tests-fixtures/a11y';
import { makeTestContext } from '../../../../tests-fixtures/testWorld';
import type { CharacterSheetState } from '../useCharacterSheet';

const registryRef: { current: { byType: (t: string) => Entity[] } | null } = { current: null };
const ensureTypePacks = vi.fn(async (_type: string) => undefined);

vi.mock('@/data5e/hooks', () => ({ useRegistry: () => registryRef.current }));
vi.mock('@/data5e/loader', () => ({ ensureTypePacks: (t: string) => ensureTypePacks(t) }));
// The books as the character sees them: the shared registry unless a test says otherwise.
const viewFor = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/data5e/registryView', () => ({
  registryViewFor: (registry: unknown) => viewFor.current ?? registry,
}));
// The device's source settings, as the Sources page leaves them; everything by default.
const device = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock('@/stores/sourcePolicy', async () => {
  const { ALLOW_ALL } = await import('@/data5e/sourceFilter');
  return { useSourcePolicy: () => device.current ?? ALLOW_ALL };
});

const dialogs = vi.hoisted(() => ({
  askChoice: vi.fn<(...args: unknown[]) => Promise<string | null>>(() => Promise.resolve(null)),
  askText: vi.fn<(...args: unknown[]) => Promise<string | null>>(() => Promise.resolve(null)),
}));
vi.mock('@/ui/dialogs', () => dialogs);

// vaul renders through a portal with animation; a pass-through keeps the test
// about the drawer's own states rather than the library's. Controlled sheets
// (Add container) honor `open`, `Close`, and `onCloseAutoFocus`; uncontrolled
// sheets (AddItemDrawer) stay open on mount so their tests can drive search
// directly.
vi.mock('vaul', async () => {
  const { cloneElement, createContext, isValidElement, useContext, useEffect, useRef } =
    await import('react');
  const SheetCtx = createContext<{
    open: boolean;
    close: () => void;
    registerOnCloseFocus: (fn?: (event: Event) => void) => void;
  }>({
    open: true,
    close: () => undefined,
    registerOnCloseFocus: () => undefined,
  });
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    Drawer: {
      Root: ({
        children,
        open,
        onOpenChange,
      }: {
        children?: React.ReactNode;
        open?: boolean;
        onOpenChange?: (open: boolean) => void;
      }) => {
        const controlled = open !== undefined;
        const isOpen = controlled ? open : true;
        const onCloseFocus = useRef<((event: Event) => void) | undefined>(undefined);
        const wasOpen = useRef(isOpen);
        const opened = useRef(false);
        useEffect(() => {
          if (controlled) {
            if (wasOpen.current && !isOpen) {
              onCloseFocus.current?.(new Event('closeAutoFocus', { cancelable: true }));
            }
            wasOpen.current = isOpen;
            return;
          }
          // Exactly one open transition, which is what real vaul does.
          if (opened.current) return;
          opened.current = true;
          onOpenChange?.(true);
        });
        return (
          <SheetCtx
            value={{
              open: isOpen,
              close: () => onOpenChange?.(false),
              registerOnCloseFocus: (fn) => {
                onCloseFocus.current = fn;
              },
            }}
          >
            <div>{children}</div>
          </SheetCtx>
        );
      },
      Trigger: Pass,
      Portal: ({ children }: { children?: React.ReactNode }) => {
        const { open } = useContext(SheetCtx);
        return open ? <div>{children}</div> : null;
      },
      Overlay: Pass,
      Content: ({
        children,
        onCloseAutoFocus,
      }: {
        children?: React.ReactNode;
        onCloseAutoFocus?: (event: Event) => void;
      }) => {
        const { registerOnCloseFocus } = useContext(SheetCtx);
        registerOnCloseFocus(onCloseAutoFocus);
        return <div>{children}</div>;
      },
      Title: Pass,
      Close: ({ children, asChild }: { children?: React.ReactNode; asChild?: boolean }) => {
        const { close } = useContext(SheetCtx);
        if (asChild && isValidElement<{ onClick?: () => void }>(children)) {
          return cloneElement(children, {
            onClick: () => {
              children.props.onClick?.();
              close();
            },
          });
        }
        return <div>{children}</div>;
      },
    },
  };
});

const {
  AddItemDrawer,
  Component: InventoryTab,
  equipMatters,
  untrainedSays,
} = await import('./InventoryTab');

const items = (...names: string[]): Entity[] =>
  names.map((name) => ({ name, source: 'PHB' }) as Entity);

function renderTab(pool: Entity[] | null) {
  registryRef.current = pool === null ? null : { byType: (t) => (t === 'baseitem' ? pool : []) };
  render(<AddItemDrawer onAdd={() => undefined} />);
}

const search = () => screen.getByPlaceholderText('Search items…');

beforeEach(() => {
  ensureTypePacks.mockClear();
  ensureTypePacks.mockResolvedValue(undefined);
  dialogs.askChoice.mockReset();
  dialogs.askChoice.mockResolvedValue(null);
  dialogs.askText.mockReset();
  dialogs.askText.mockResolvedValue(null);
});
afterEach(cleanup);

describe('AddItemDrawer while the item compendium is still arriving', () => {
  it('says it is downloading rather than showing an empty list', () => {
    renderTab([]);
    fireEvent.change(search(), { target: { value: 'sword' } });

    expect(screen.getByText(/Downloading the item compendium/)).toBeTruthy();
    // The custom-item escape hatch is the point of mentioning it.
    expect(screen.getByPlaceholderText('Or add a custom item…')).toBeTruthy();
  });

  it('treats a registry that has not loaded at all the same way', () => {
    renderTab(null);
    expect(screen.getByText(/Downloading the item compendium/)).toBeTruthy();
  });

  it('does not claim to be downloading once the load has finished empty', async () => {
    // A pack that resolves but yields no items (renamed data files in a future
    // tag, say) must not sit on a download message forever.
    renderTab([]);
    expect(await screen.findByText(/loaded, but it contains no items/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('offers a retry when the download fails', async () => {
    ensureTypePacks.mockRejectedValueOnce(new Error('offline'));
    renderTab([]);

    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText(/Could not download the item compendium/)).toBeTruthy();
    ensureTypePacks.mockClear();
    fireEvent.click(retry);
    expect(ensureTypePacks).toHaveBeenCalledExactlyOnceWith('item');
  });
});

describe('AddItemDrawer once items are queryable', () => {
  it('prompts for a query instead of sitting blank', () => {
    renderTab(items('Longsword', 'Shortsword'));
    const prompt = 'Type at least two letters to search 2 items, or pick a kind.';
    expect(screen.getByText(prompt)).toBeTruthy();
    // One letter is below the search threshold, so the prompt stands.
    fireEvent.change(search(), { target: { value: 's' } });
    expect(screen.getByText(prompt)).toBeTruthy();
  });

  it('lists matches', () => {
    renderTab(items('Longsword', 'Shortsword', 'Shield'));
    fireEvent.change(search(), { target: { value: 'sword' } });

    expect(screen.getByRole('button', { name: /Longsword/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Shortsword/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Shield/ })).toBeNull();
    expect(screen.queryByText(/Downloading/)).toBeNull();
  });

  it('lists a kind without a word typed, and narrows it by one', () => {
    const pool = [
      { name: 'Longsword', source: 'PHB', type: 'M', weaponCategory: 'martial' },
      { name: 'Dagger', source: 'PHB', type: 'M', weaponCategory: 'simple' },
      { name: '+1 Moon Sickle', source: 'TCE', type: 'M', rarity: 'uncommon' },
      { name: 'Leather Armor', source: 'PHB', type: 'LA' },
      { name: 'Potion of Healing', source: 'DMG', type: 'P', rarity: 'common' },
      { name: 'Rope', source: 'PHB', type: 'G', rarity: 'none' },
      { name: 'Bag of Holding', source: 'DMG', rarity: 'uncommon', wondrous: true },
    ] as unknown as Entity[];
    renderTab(pool);
    const kinds = within(screen.getByRole('group', { name: 'Show' }));
    expect(kinds.getByRole('button', { name: 'Weapons, 3' })).toBeTruthy();
    expect(kinds.getByRole('button', { name: 'Magic, 2' })).toBeTruthy();
    fireEvent.click(kinds.getByRole('button', { name: 'Weapons, 3' }));
    // Everyday ones first, then by name, with nothing typed.
    expect(
      screen
        .getAllByRole('button', { name: /Dagger|Longsword|Moon Sickle|Rope/ })
        .map((b) => b.textContent?.replace(/PHB|TCE/, '')),
    ).toEqual(['Dagger', 'Longsword', '+1 Moon Sickle']);
    fireEvent.change(search(), { target: { value: 'long' } });
    expect(screen.queryByRole('button', { name: /Dagger/ })).toBeNull();
    expect(kinds.getByRole('button', { name: 'Weapons, 1' })).toBeTruthy();
    fireEvent.click(kinds.getByRole('button', { name: 'Gear, 0' }));
    expect(screen.getByText('No items match “long”.')).toBeTruthy();
  });

  it('distinguishes "no match" from "not downloaded yet"', () => {
    renderTab(items('Longsword'));
    fireEvent.change(search(), { target: { value: 'banjo' } });

    expect(screen.getByText('No items match “banjo”.')).toBeTruthy();
    expect(screen.queryByText(/Downloading/)).toBeNull();
  });
});

// A11Y-001: each row's attune, quantity and remove controls were bare glyphs
// or an icon named by a tooltip, and the equip and attune toggles had no state.
/**
 * Opens an item's menu and picks `pick` from it (null closes it). Returns what
 * it offered, label by id.
 */
async function itemMenu(name: string, pick: string | null = null) {
  dialogs.askChoice.mockResolvedValueOnce(pick);
  fireEvent.click(screen.getByRole('button', { name: `Options for ${name}` }));
  const asked = dialogs.askChoice.mock.lastCall?.[0] as {
    title: string;
    options: Array<{ id: string; label: string }>;
  };
  expect(asked.title).toBe(name);
  await act(async () => undefined);
  return Object.fromEntries(asked.options.map((o) => [o.id, o.label]));
}

/** The section under the heading `title`. */
function sectionOf(title: RegExp) {
  const section = screen.getByRole('heading', { name: title }).closest('section');
  if (section === null) throw new Error(`no section ${String(title)}`);
  return within(section);
}

describe('InventoryTab rows', () => {
  /** The tab over a doc holding an equipped Longsword and a carried Rope. */
  function renderRows() {
    // No registry: every entry stays plain text, which is all these rows need.
    registryRef.current = null;
    const doc = newCharacterDoc('i1', 'Hero', 't');
    doc.equipment = [
      { id: 'a', custom: { name: 'Longsword' }, qty: 1, equipped: true, attuned: false },
      { id: 'b', custom: { name: 'Rope' }, qty: 2, equipped: false, attuned: false },
    ];
    let current = doc;
    const update = (recipe: (d: CharacterDoc) => void) => {
      const d = structuredClone(current);
      recipe(d);
      current = d;
      view.rerender(<RouterProvider router={router()} />);
    };
    const router = () =>
      createMemoryRouter([
        {
          path: '/',
          element: (
            <Outlet
              context={
                {
                  doc: current,
                  sheet: deriveSheet(current, makeTestContext()),
                  update,
                } as unknown as CharacterSheetState
              }
            />
          ),
          children: [{ index: true, element: <InventoryTab /> }],
        },
      ]);
    const view = render(<RouterProvider router={router()} />);
  }

  it('names every control, after the item it acts on', () => {
    renderRows();
    expect(namelessControls()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Increase Rope quantity' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Decrease Rope quantity' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Options for Longsword' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Search items' })).toBeTruthy();
  });

  it('offers to take back a removed item, and moves focus to the offer', async () => {
    renderRows();
    expect(await itemMenu('Rope', 'remove')).toMatchObject({ remove: 'Remove' });
    expect(screen.queryByText('Rope')).toBeNull();
    const undo = screen.getByRole('button', { name: 'Undo: Removed Rope' });
    expect(document.activeElement).toBe(undo);
  });

  it('says what is equipped by its section, and offers what each state can become', async () => {
    renderRows();
    expect(sectionOf(/^Equipped/).getByText('Longsword')).toBeTruthy();
    expect(sectionOf(/^Backpack/).getByText('Rope')).toBeTruthy();
    expect(await itemMenu('Rope')).toMatchObject({ equip: 'Equip' });
    expect(await itemMenu('Longsword')).toMatchObject({ equip: 'Unequip', attune: 'Attune' });
    expect(screen.queryByText('attuned')).toBeNull();
    await itemMenu('Longsword', 'attune');
    expect(sectionOf(/^Equipped/).getByText('attuned')).toBeTruthy();
    expect(await itemMenu('Longsword', 'attune')).toMatchObject({ attune: 'End attunement' });
    expect(screen.queryByText('attuned')).toBeNull();
  });

  it('takes focus along when an item changes section', async () => {
    renderRows();
    await itemMenu('Longsword', 'equip');
    const menu = sectionOf(/^Backpack/).getByRole('button', { name: 'Options for Longsword' });
    expect(document.activeElement).toBe(menu);
  });

  it('shows a count to step only past one, and keeps it while it is stepped', async () => {
    renderRows();
    expect(screen.queryByRole('button', { name: 'Increase Longsword quantity' })).toBeNull();
    expect(Object.keys(await itemMenu('Rope'))).not.toContain('another');

    // Down to one, the stepper stays under the finger; it goes no lower.
    const down = () => screen.getByRole('button', { name: 'Decrease Rope quantity' });
    expect(down().getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(down());
    expect(down().getAttribute('aria-disabled')).toBe('true');
    expect(down().nextElementSibling?.textContent).toBe('Quantity 1');
    fireEvent.click(down());
    expect(down().nextElementSibling?.textContent).toBe('Quantity 1');

    // One of a thing takes another from its menu, and then has a count.
    expect(await itemMenu('Longsword', 'another')).toMatchObject({ another: 'Add another' });
    const up = screen.getByRole('button', { name: 'Increase Longsword quantity' });
    expect(up.previousElementSibling?.textContent).toBe('Quantity 2');
  });
});

describe('InventoryTab with an item whose entry is gone', () => {
  const ring = { name: 'Ring of Protection', source: 'DMG', reqAttune: true } as unknown as Entity;
  function renderGone(data?: Partial<CharacterSheetState['data']>) {
    registryRef.current = {
      byType: () => [],
      get: (_type: string, name: string) => (name === 'Ring of Protection' ? ring : undefined),
    } as unknown as typeof registryRef.current;
    const doc = newCharacterDoc('i2', 'Hero', 't');
    doc.equipment = [
      {
        id: 'r',
        ref: { name: 'Ring of Protection', source: 'DMG' },
        qty: 1,
        equipped: true,
        attuned: true,
      },
      // A homebrew item deleted from its collection: the key the engine keeps, lowercased.
      {
        id: 's',
        ref: { name: 'sunblade aegis', source: 'myhomebrew' },
        qty: 1,
        equipped: true,
        attuned: true,
      },
      {
        id: 'p',
        ref: { name: 'pack of somewhere', source: 'x' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
    ];
    const router = createMemoryRouter([
      {
        path: '/',
        element: (
          <Outlet
            context={
              {
                doc,
                sheet: deriveSheet(doc, makeTestContext()),
                update: () => undefined,
                data,
              } as unknown as CharacterSheetState
            }
          />
        ),
        children: [{ index: true, element: <InventoryTab /> }],
      },
    ]);
    render(<RouterProvider router={router} />);
  }

  it('marks equipped gear that is gone as missing, by its name, and frees its attunement', () => {
    renderGone();
    expect(screen.getByText('attunement 1/3')).toBeTruthy();
    expect(screen.getAllByText('Missing')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Options for Sunblade Aegis' })).toBeTruthy();
    // In the backpack it may still be downloading, so it is not called missing.
    expect(screen.getByRole('button', { name: 'Options for Pack of Somewhere' })).toBeTruthy();
  });

  it("reads the character's own view: a file its switch brings back is not missing", () => {
    const blade = { name: 'Sunblade Aegis', source: 'MyHomebrew' } as unknown as Entity;
    viewFor.current = {
      byType: () => [],
      get: (_type: string, name: string) =>
        name === 'Ring of Protection' ? ring : name === 'sunblade aegis' ? blade : undefined,
    };
    try {
      renderGone();
      expect(screen.queryByText('Missing')).toBeNull();
      expect(screen.getByText('attunement 2/3')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Options for Sunblade Aegis' })).toBeTruthy();
    } finally {
      viewFor.current = null;
    }
  });

  it('calls nothing missing while equipped gear could not be downloaded', () => {
    renderGone({
      equipment: { status: 'error', error: 'offline', offline: true, retry: () => undefined },
    });
    expect(screen.queryByText('Missing')).toBeNull();
    expect(screen.getByText('attunement 2/3')).toBeTruthy();
  });
});

describe('InventoryTab with an item the free rules leave out', () => {
  async function renderFreeRules() {
    const { normalizeDataset } = await import('@/data5e/normalize');
    registryRef.current = normalizeDataset(
      new Map([
        [
          'items.json',
          {
            item: [
              { name: 'Bag of Holding', source: 'DMG', srd: true, rarity: 'uncommon' },
              { name: 'Wand of Orcus', source: 'DMG', rarity: 'artifact', reqAttune: true },
            ],
          },
        ],
      ]),
      { scope: 'srd' },
    ) as unknown as typeof registryRef.current;
    const doc = newCharacterDoc('i3', 'Hero', 't');
    doc.equipment = [
      {
        id: 'w',
        ref: { name: 'Wand of Orcus', source: 'DMG' },
        qty: 1,
        equipped: true,
        attuned: true,
      },
      {
        id: 'b',
        ref: { name: 'Bag of Holding', source: 'DMG' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
      {
        id: 'g',
        ref: { name: 'Ring of Nowhere', source: 'HB' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    const router = createMemoryRouter([
      {
        path: '/',
        element: (
          <Outlet
            context={
              {
                doc,
                sheet: deriveSheet(doc, makeTestContext()),
                update: () => undefined,
              } as unknown as CharacterSheetState
            }
          />
        ),
        children: [{ index: true, element: <InventoryTab /> }],
      },
    ]);
    render(<RouterProvider router={router} />);
  }

  it('keeps its saved name, tags it as outside the free rules, and does not call it missing', async () => {
    await renderFreeRules();
    expect(screen.getByRole('button', { name: 'Options for Wand of Orcus' })).toBeTruthy();
    expect(screen.getAllByText('Not in the free rules')).toHaveLength(1);
    // Only the gear no file holds is missing.
    expect(screen.getAllByText('Missing')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Options for Ring of Nowhere' })).toBeTruthy();
  });
});

// GAME-005: the item search follows the character's own source list.
describe("InventoryTab item search under a character's own sources", () => {
  it("searches only the character's books, and says whose list hid the rest", () => {
    const pool = [
      { name: 'Longsword', source: 'PHB' },
      { name: 'Sword of Answering', source: 'XGE' },
    ] as Entity[];
    registryRef.current = { byType: (t) => (t === 'baseitem' ? pool : []) };
    const doc = newCharacterDoc('i2', 'Hero', 't');
    doc.allowedSources = ['PHB'];
    const ctx = {
      doc,
      sheet: deriveSheet(doc, makeTestContext()),
      update: () => undefined,
    } as unknown as CharacterSheetState;
    const router = createMemoryRouter([
      {
        path: '/',
        element: <Outlet context={ctx} />,
        children: [{ index: true, element: <InventoryTab /> }],
      },
    ]);
    render(<RouterProvider router={router} />);
    fireEvent.change(search(), { target: { value: 'sword' } });

    expect(screen.getByRole('button', { name: /Longsword/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sword of Answering/ })).toBeNull();
    expect(screen.getByText(/1 outside this character's sources/)).toBeTruthy();
    expect(screen.queryByText("Not in this character's sources")).toBeNull();

    // Shown anyway on request, and labelled as outside the list.
    fireEvent.click(screen.getByText(/1 outside this character's sources/));
    const revealed = screen.getByRole('button', { name: /Sword of Answering/ });
    expect(revealed.textContent).toContain("Not in this character's sources");
    expect(screen.getByRole('button', { name: /Longsword/ }).textContent).not.toContain('Not in');
  });
});

// A11Y-003: the sheet's first control is its search box. Focusing that on a
// touch screen pops the on-screen keyboard over the list, so there the sheet
// itself takes focus; with a mouse or keyboard Radix focuses the box as usual.
describe('Add item focus on open', () => {
  const pointer = (coarse: boolean) => {
    window.matchMedia = (query: string) =>
      ({ matches: coarse && query === '(pointer: coarse)', media: query }) as MediaQueryList;
  };

  /** Opens as Radix does: a cancelable auto-focus event on the sheet's content. */
  function open() {
    const content = document.createElement('div');
    content.tabIndex = -1;
    document.body.append(content);
    content.addEventListener('focusScope.autoFocusOnMount', focusSheetOnTouch);
    const event = new CustomEvent('focusScope.autoFocusOnMount', { cancelable: true });
    content.dispatchEvent(event);
    return { content, event };
  }

  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
    document.body.replaceChildren();
  });

  it('focuses the sheet, not the search box, on a coarse pointer', () => {
    pointer(true);
    const { content, event } = open();
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(content);
  });

  it('leaves Radix to focus the search box on a fine pointer', () => {
    pointer(false);
    const { content, event } = open();
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).not.toBe(content);
  });
});

describe("InventoryTab item search under a character's collection switches (ADR-002 E2)", () => {
  it('drops a source switched off for this character, and keeps every other book', () => {
    const pool = [
      { name: 'Longsword', source: 'PHB' },
      { name: 'Sword of Answering', source: 'XGE' },
      { name: 'Sword of the Tide', source: 'MyHomebrew' },
    ] as Entity[];
    registryRef.current = { byType: (t) => (t === 'baseitem' ? pool : []) };
    const doc = newCharacterDoc('i3', 'Osk', 't');
    doc.sourceSwitches = { off: ['MyHomebrew'] };
    const ctx = {
      doc,
      sheet: deriveSheet(doc, makeTestContext()),
      update: () => undefined,
    } as unknown as CharacterSheetState;
    const router = createMemoryRouter([
      {
        path: '/',
        element: <Outlet context={ctx} />,
        children: [{ index: true, element: <InventoryTab /> }],
      },
    ]);
    render(<RouterProvider router={router} />);
    fireEvent.change(search(), { target: { value: 'sword' } });

    expect(screen.getByRole('button', { name: /Longsword/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sword of Answering/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sword of the Tide/ })).toBeNull();
    expect(screen.getByText(/1 outside this character's sources/)).toBeTruthy();
  });

  it('names both when the device hides a book and a switch another (ADR-002 U11)', () => {
    device.current = { mode: 'all', except: ['XGE'] };
    try {
      const pool = [
        { name: 'Longsword', source: 'PHB' },
        { name: 'Sword of Answering', source: 'XGE' },
        { name: 'Sword of the Tide', source: 'MyHomebrew' },
      ] as Entity[];
      registryRef.current = { byType: (t) => (t === 'baseitem' ? pool : []) };
      const doc = newCharacterDoc('i4', 'Osk', 't');
      doc.sourceSwitches = { off: ['MyHomebrew'] };
      const ctx = {
        doc,
        sheet: deriveSheet(doc, makeTestContext()),
        update: () => undefined,
      } as unknown as CharacterSheetState;
      const router = createMemoryRouter([
        {
          path: '/',
          element: <Outlet context={ctx} />,
          children: [{ index: true, element: <InventoryTab /> }],
        },
      ]);
      render(<RouterProvider router={router} />);
      fireEvent.change(search(), { target: { value: 'sword' } });
      fireEvent.click(
        screen.getByText(
          "2 hidden by your source settings and this character's switches. Show them anyway",
        ),
      );
      // The item hidden by Osk's switch carries the outside-sources label,
      // while an allowed item does not. Sword of Answering (hidden only by the
      // device) is left unchecked while its label under 'both' is undecided.
      expect(screen.getByRole('button', { name: /Sword of the Tide/ }).textContent).toContain(
        "Not in this character's sources",
      );
      expect(screen.getByRole('button', { name: /Longsword/ }).textContent).not.toContain('Not in');
    } finally {
      device.current = undefined;
    }
  });
});

describe('InventoryTab controls where they change something', () => {
  const pool: Record<string, Entity> = {
    'Leather Armor': { name: 'Leather Armor', source: 'XPHB', type: 'LA|XPHB', ac: 11, weight: 10 },
    Quill: { name: 'Quill', source: 'PHB', type: 'G', rarity: 'none', weight: 0.5 },
    'Ring of Protection': {
      name: 'Ring of Protection',
      source: 'DMG',
      type: 'RG',
      rarity: 'rare',
      reqAttune: true,
    },
  } as unknown as Record<string, Entity>;
  function renderWizard(rules?: { armorTraining: 'applied' | 'off' }) {
    registryRef.current = {
      byType: () => [],
      get: (_type: string, name: string) => pool[name],
    } as unknown as typeof registryRef.current;
    const doc = newCharacterDoc('i3', 'Wizard', 't');
    doc.rulesVersion = '2024';
    doc.equipment = [
      {
        id: 'l',
        ref: { name: 'Leather Armor', source: 'XPHB' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
      { id: 'q', ref: { name: 'Quill', source: 'PHB' }, qty: 3, equipped: false, attuned: false },
      {
        id: 'r',
        ref: { name: 'Ring of Protection', source: 'DMG' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
      { id: 'c', custom: { name: 'Lucky stone' }, qty: 1, equipped: false, attuned: false },
      {
        id: 'n',
        custom: { name: 'Prayer wheel', note: 'from starting equipment' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
      {
        id: 'na',
        custom: { name: 'Old keepsake', note: 'from starting equipment' },
        qty: 1,
        equipped: false,
        attuned: true,
      },
    ];
    const router = createMemoryRouter([
      {
        path: '/',
        element: (
          <Outlet
            context={
              {
                doc,
                sheet: {
                  ...deriveSheet(doc, makeTestContext()),
                  armorProfs: [],
                  // The engine's reading of the worn Leather Armor (calcAc).
                  untrainedArmor: [{ id: 'l', name: 'Leather Armor', category: 'light' }],
                  ...(rules === undefined ? {} : { rules }),
                },
                update: () => undefined,
              } as unknown as CharacterSheetState
            }
          />
        ),
        children: [{ index: true, element: <InventoryTab /> }],
      },
    ]);
    render(<RouterProvider router={router} />);
  }

  it('offers Attune only where it can matter, and Equip not on gear that does nothing worn', async () => {
    renderWizard();
    const offered = async (name: string) => {
      const ids = Object.keys(await itemMenu(name));
      return ids.filter((id) => id === 'equip' || id === 'attune');
    };
    expect(await offered('Quill')).toEqual([]);
    expect(await offered('Leather Armor')).toEqual(['equip']);
    expect(await offered('Ring of Protection')).toEqual(['equip', 'attune']);
    // A custom item says nothing of itself, so both stay.
    expect(await offered('Lucky stone')).toEqual(['equip', 'attune']);
    // A mundane starting-equipment fallback note shows neither Equip nor Attune,
    // unless already attuned so it can still be undone.
    expect(await offered('Prayer wheel')).toEqual([]);
    expect(await offered('Old keepsake')).toEqual(['attune']);
  });

  it('says what an item is under its name, and whether one that asks for attunement has it', () => {
    renderWizard();
    const under = (name: string) =>
      screen.getByText(name).closest('div')?.querySelector('.text-caption')?.textContent;
    expect(under('Leather Armor')).toBe('AC 11 · 10 lb');
    expect(under('Quill')).toBe('0.5 lb each');
    expect(under('Ring of Protection')).toMatch(/·not attuned$/);
  });

  it('warns of armor worn without training, by the rules the character plays', () => {
    renderWizard();
    expect(
      screen.getByText(
        'No light armor training: Disadvantage on Strength and Dexterity rolls, and no spellcasting. House rules can turn this off.',
      ),
    ).toBeTruthy();
    expect(untrainedSays('shield', '2024', true)).toBe(
      'No shield training: it gives no AC. House rules can turn this off.',
    );
    expect(untrainedSays('heavy', '2014', true)).toMatch(
      /^Not proficient with heavy armor: disadvantage on Strength/,
    );
    // A 2014 shield costs what armor does: shields are armor there.
    expect(untrainedSays('shield', '2014', true)).toMatch(/no spellcasting/);
  });

  it('says the house rule waives the cost when the table turned it off', () => {
    renderWizard({ armorTraining: 'off' });
    expect(
      screen.getByText('No light armor training. Your house rules waive what it costs.'),
    ).toBeTruthy();
  });

  it('says what everything carried weighs', () => {
    renderWizard();
    // Leather Armor 10 lb and three Quills at 0.5 lb; the ring and the stone have no weight.
    expect(screen.getByText('carrying 11.5 lb')).toBeTruthy();
  });

  it('counts magic and homebrew effects as worth equipping', () => {
    expect(equipMatters({ name: 'Rope', type: 'G', rarity: 'none' } as unknown as Entity)).toBe(
      false,
    );
    expect(
      equipMatters({ name: 'Lucky Quill', type: 'G', castGuidance: { v: 1 } } as unknown as Entity),
    ).toBe(true);
    // A Workshop item marked Mundane keeps its bonuses as plain fields.
    expect(
      equipMatters({ name: 'Warding Lens', type: 'SCF', bonusAc: '+1' } as unknown as Entity),
    ).toBe(true);
    expect(
      equipMatters({ name: 'Fire Charm', type: 'G', resist: ['fire'] } as unknown as Entity),
    ).toBe(true);
    expect(
      equipMatters({ name: 'Cloak', rarity: 'uncommon', wondrous: true } as unknown as Entity),
    ).toBe(true);
  });
});

describe('InventoryTab stored items / Bag of Holding weight exclusion', () => {
  const pool: Record<string, Entity> = {
    'Chain Mail': { name: 'Chain Mail', source: 'PHB', type: 'HA', ac: 16, weight: 55 },
    Longsword: {
      name: 'Longsword',
      source: 'PHB',
      type: 'M',
      weaponCategory: 'martial',
      weight: 3,
    },
    'Hempen Rope': { name: 'Hempen Rope', source: 'PHB', type: 'G', rarity: 'none', weight: 10 },
    Rations: { name: 'Rations', source: 'PHB', type: 'G', rarity: 'none', weight: 2 },
  } as unknown as Record<string, Entity>;

  function renderStateful(
    initial: CharacterDoc['equipment'],
    containers?: CharacterDoc['containers'],
  ) {
    registryRef.current = {
      byType: () => [],
      get: (_type: string, name: string) => pool[name],
    } as unknown as typeof registryRef.current;
    const doc = newCharacterDoc('bag-1', 'Hero', 't');
    doc.equipment = initial;
    if (containers !== undefined) doc.containers = containers;
    let current = doc;
    const updateCalls = vi.fn();
    const update = (recipe: (d: CharacterDoc) => void) => {
      updateCalls();
      const d = structuredClone(current);
      recipe(d);
      current = d;
      view.rerender(<RouterProvider router={router()} />);
    };
    const restore = (prev: CharacterDoc) => {
      current = structuredClone(prev);
      view.rerender(<RouterProvider router={router()} />);
      return Promise.resolve(true);
    };
    const router = () =>
      createMemoryRouter([
        {
          path: '/',
          element: (
            <Outlet
              context={
                {
                  doc: current,
                  sheet: deriveSheet(current, makeTestContext()),
                  update,
                  restore,
                } as unknown as CharacterSheetState
              }
            />
          ),
          children: [{ index: true, element: <InventoryTab /> }],
        },
      ]);
    const view = render(<RouterProvider router={router()} />);
    return {
      getDoc: () => current,
      updateCalls,
      mutateDoc: (recipe: (d: CharacterDoc) => void) => {
        const d = structuredClone(current);
        recipe(d);
        current = d;
        view.rerender(<RouterProvider router={router()} />);
      },
    };
  }

  it('excludes stored items from carried weight and shows Stored / Bag of Holding', () => {
    renderStateful([
      {
        id: 'armor',
        ref: { name: 'Chain Mail', source: 'PHB' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
      {
        id: 'rope',
        ref: { name: 'Hempen Rope', source: 'PHB' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
      {
        id: 'rations',
        ref: { name: 'Rations', source: 'PHB' },
        qty: 5,
        equipped: false,
        attuned: false,
        location: 'stored',
      },
    ]);

    // Chain Mail (55) + Rope (10) = 65 lb carried; 5× Rations (10 lb) stored.
    expect(screen.getByText('carrying 65 lb · 10 lb stored')).toBeTruthy();
    const storedHeading = screen.getByRole('heading', { name: /Stored \/ Bag of Holding/ });
    const storedSection = storedHeading.closest('section');
    if (storedSection === null) throw new Error('missing Stored section');
    expect(within(storedSection).getByText('Rations')).toBeTruthy();
    const more = within(storedSection).getByRole('button', { name: 'Increase Rations quantity' });
    expect(more.previousElementSibling?.textContent).toBe('Quantity 5');
    expect(namelessControls()).toEqual([]);
  });

  it('moves items between Backpack and Stored and updates carried weight immediately', async () => {
    const { getDoc } = renderStateful([
      {
        id: 'rope',
        ref: { name: 'Hempen Rope', source: 'PHB' },
        qty: 2,
        equipped: false,
        attuned: false,
      },
      {
        id: 'rations',
        ref: { name: 'Rations', source: 'PHB' },
        qty: 3,
        equipped: false,
        attuned: false,
      },
    ]);

    expect(screen.getByText('carrying 26 lb')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Stored \/ Bag of Holding/ })).toBeNull();

    // Store 2× Hempen Rope (20 lb) -> carried drops to 6 lb, stored becomes 20 lb.
    expect(await itemMenu('Hempen Rope', 'store')).toMatchObject({ store: 'Store' });
    expect(getDoc().equipment.find((e) => e.id === 'rope')?.location).toBe('stored');
    expect(screen.getByText('carrying 6 lb · 20 lb stored')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Stored \/ Bag of Holding/ })).toBeTruthy();

    // Move Hempen Rope back to Backpack -> back to 26 lb carried, Stored section hides.
    expect(await itemMenu('Hempen Rope', 'store')).toMatchObject({ store: 'Move to backpack' });
    expect(getDoc().equipment.find((e) => e.id === 'rope')?.location).toBeUndefined();
    expect(screen.getByText('carrying 26 lb')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Stored \/ Bag of Holding/ })).toBeNull();
  });

  it('clears stored location and restores weight when equipping a stored item', async () => {
    const { getDoc } = renderStateful([
      {
        id: 'sword',
        ref: { name: 'Longsword', source: 'PHB' },
        qty: 1,
        equipped: false,
        attuned: false,
        location: 'stored',
      },
    ]);

    expect(screen.getByText('carrying 0 lb · 3 lb stored')).toBeTruthy();

    await itemMenu('Longsword', 'equip');
    const sword = getDoc().equipment.find((e) => e.id === 'sword');
    expect(sword?.equipped).toBe(true);
    expect(sword?.location).toBeUndefined();
    expect(screen.getByText('carrying 3 lb')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Stored \/ Bag of Holding/ })).toBeNull();
    // Equipped rows do not offer the Store toggle until unequipped.
    expect(Object.keys(await itemMenu('Longsword'))).not.toContain('store');
  });

  it('creates named containers, moves items between them, tracks weights, and returns items on delete', async () => {
    const { getDoc } = renderStateful([
      {
        id: 'rope',
        ref: { name: 'Hempen Rope', source: 'PHB' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
      {
        id: 'rations',
        ref: { name: 'Rations', source: 'PHB' },
        qty: 5,
        equipped: false,
        attuned: false,
      },
    ]);

    // Quick-add Bag of Holding (weightless) and custom carried Belt Pouch.
    fireEvent.click(screen.getByRole('button', { name: 'Add container' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bag of Holding' }));
    expect(getDoc().containers).toHaveLength(1);
    const bagId = getDoc().containers?.[0]?.id ?? '';
    expect(getDoc().containers?.[0]).toMatchObject({ name: 'Bag of Holding', weightless: true });

    fireEvent.click(screen.getByRole('button', { name: 'Add container' }));
    fireEvent.change(screen.getByLabelText('Custom container name'), {
      target: { value: 'Satchel' },
    });
    fireEvent.click(screen.getByLabelText(/Weightless/));
    fireEvent.click(screen.getByRole('button', { name: 'Create container' }));
    expect(getDoc().containers).toHaveLength(2);
    const satchelId = getDoc().containers?.[1]?.id ?? '';
    expect(getDoc().containers?.[1]).toMatchObject({ name: 'Satchel', weightless: false });

    // Move Hempen Rope (10 lb) into weightless Bag of Holding -> carried drops from 20 lb to 10 lb.
    dialogs.askChoice.mockResolvedValueOnce('move').mockResolvedValueOnce(bagId);
    fireEvent.click(screen.getByRole('button', { name: 'Options for Hempen Rope' }));
    await vi.waitFor(() =>
      expect(getDoc().equipment.find((e) => e.id === 'rope')?.location).toBe(bagId),
    );
    expect(screen.getByText('carrying 10 lb · 10 lb stored')).toBeTruthy();

    // Move Rations (10 lb) into carried Satchel -> still counts toward carried weight (10 lb).
    dialogs.askChoice.mockResolvedValueOnce('move').mockResolvedValueOnce(satchelId);
    fireEvent.click(screen.getByRole('button', { name: 'Options for Rations' }));
    await vi.waitFor(() =>
      expect(getDoc().equipment.find((e) => e.id === 'rations')?.location).toBe(satchelId),
    );
    expect(screen.getByText('carrying 10 lb · 10 lb stored')).toBeTruthy();

    // Delete Bag of Holding -> Hempen Rope moves safely back to Backpack, Undo restores both.
    dialogs.askChoice.mockResolvedValueOnce('delete');
    fireEvent.click(screen.getByRole('button', { name: 'Manage Bag of Holding' }));
    await vi.waitFor(() => expect(getDoc().containers).toHaveLength(1));
    expect(getDoc().equipment.find((e) => e.id === 'rope')?.location).toBeUndefined();
    expect(screen.getByText('carrying 20 lb')).toBeTruthy();

    const undoBtn = screen.getByRole('button', { name: 'Undo: Deleted Bag of Holding' });
    expect(document.activeElement).toBe(undoBtn);
    fireEvent.click(undoBtn);
    expect(getDoc().containers).toHaveLength(2);
    expect(getDoc().equipment.find((e) => e.id === 'rope')?.location).toBe(bagId);
    expect(screen.getByText('carrying 10 lb · 10 lb stored')).toBeTruthy();
  });

  it('tracks legacy stored weight separately from named weightless containers', () => {
    renderStateful(
      [
        {
          id: 'armor',
          ref: { name: 'Chain Mail', source: 'PHB' },
          qty: 1,
          equipped: true,
          attuned: false,
        },
        {
          id: 'rope',
          ref: { name: 'Hempen Rope', source: 'PHB' },
          qty: 1,
          equipped: false,
          attuned: false,
          location: 'stored',
        },
        {
          id: 'rations',
          ref: { name: 'Rations', source: 'PHB' },
          qty: 5,
          equipped: false,
          attuned: false,
          location: 'bag-1',
        },
      ],
      [{ id: 'bag-1', name: 'Saddlebags', weightless: true }],
    );

    // Total excluded on Backpack summary = 10 lb (legacy) + 10 lb (Saddlebags) = 20 lb.
    expect(screen.getByText('carrying 55 lb · 20 lb stored')).toBeTruthy();
    // Legacy Stored / Bag of Holding header reports only its own 10 lb, not 20 lb.
    const storedSection = screen
      .getByRole('heading', { name: /Stored \/ Bag of Holding/ })
      .closest('section');
    if (storedSection === null) throw new Error('missing Stored section');
    expect(within(storedSection).getByText('10 lb excluded')).toBeTruthy();
    expect(within(storedSection).queryByText('20 lb excluded')).toBeNull();
  });

  it('renames containers, toggles weightless/carried, and keeps controls named', async () => {
    const { getDoc } = renderStateful(
      [
        {
          id: 'rope',
          ref: { name: 'Hempen Rope', source: 'PHB' },
          qty: 1,
          equipped: false,
          attuned: false,
          location: 'bag-1',
        },
      ],
      [{ id: 'bag-1', name: 'Saddlebags', weightless: true }],
    );
    expect(namelessControls()).toEqual([]);
    expect(screen.getByText('carrying 0 lb · 10 lb stored')).toBeTruthy();

    // Rename container.
    dialogs.askChoice.mockResolvedValueOnce('rename');
    dialogs.askText.mockResolvedValueOnce('Pack Mule');
    fireEvent.click(screen.getByRole('button', { name: 'Manage Saddlebags' }));
    await vi.waitFor(() => expect(getDoc().containers?.[0]?.name).toBe('Pack Mule'));
    expect(screen.getByRole('heading', { name: 'Pack Mule' })).toBeTruthy();

    // Toggle weightless -> carried (weight moves into carried).
    dialogs.askChoice.mockResolvedValueOnce('weightless');
    fireEvent.click(screen.getByRole('button', { name: 'Manage Pack Mule' }));
    await vi.waitFor(() => expect(getDoc().containers?.[0]?.weightless).toBe(false));
    expect(screen.getByText('carrying 10 lb')).toBeTruthy();
  });

  it('shows orphaned item locations in Backpack with Current hint, skips no-op moves, and guards concurrent container deletion', async () => {
    const { getDoc, updateCalls, mutateDoc } = renderStateful(
      [
        {
          id: 'rope',
          ref: { name: 'Hempen Rope', source: 'PHB' },
          qty: 1,
          equipped: false,
          attuned: false,
          location: 'missing-container-id',
        },
      ],
      [{ id: 'bag-1', name: 'Bag of Holding', weightless: true }],
    );

    // Orphaned item renders inside Backpack.
    const backpackSection = screen.getByRole('heading', { name: /Backpack/ }).closest('section');
    if (backpackSection === null) throw new Error('missing Backpack section');
    expect(within(backpackSection).getByText('Hempen Rope')).toBeTruthy();

    // Move dialog labels Backpack as Current · carried, and re-picking it is a no-op.
    dialogs.askChoice.mockResolvedValueOnce('move').mockResolvedValueOnce('__backpack__');
    fireEvent.click(screen.getByRole('button', { name: 'Options for Hempen Rope' }));
    await vi.waitFor(() => expect(dialogs.askChoice).toHaveBeenCalledTimes(2));
    const callArg = dialogs.askChoice.mock.calls[1]?.[0] as {
      options: Array<{ id: string; hint?: string }>;
    };
    expect(callArg.options.find((o) => o.id === '__backpack__')?.hint).toBe('Current · carried');
    expect(updateCalls).not.toHaveBeenCalled();

    // If the picked container disappears before the move resolves, fall back to Backpack cleanly.
    let resolveMove: (v: string | null) => void = () => undefined;
    dialogs.askChoice
      .mockResolvedValueOnce('move')
      .mockImplementationOnce(() => new Promise<string | null>((r) => (resolveMove = r)));
    fireEvent.click(screen.getByRole('button', { name: 'Options for Hempen Rope' }));
    await vi.waitFor(() => expect(dialogs.askChoice).toHaveBeenCalledTimes(4));
    mutateDoc((d) => {
      delete d.containers;
    });
    resolveMove('bag-1');
    await vi.waitFor(() =>
      expect(getDoc().equipment.find((e) => e.id === 'rope')?.location).toBeUndefined(),
    );
  });

  it('resets the Add container form and returns focus on sheet close, and has zero nameless controls while open', () => {
    renderStateful([
      {
        id: 'rope',
        ref: { name: 'Hempen Rope', source: 'PHB' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
    ]);

    const addBtn = screen.getByRole('button', { name: 'Add container' });
    fireEvent.click(addBtn);
    expect(namelessControls()).toEqual([]);

    const nameInput = screen.getByLabelText('Custom container name') as HTMLInputElement;
    const weightlessBox = screen.getByLabelText(/Weightless/) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Draft Bag' } });
    fireEvent.click(weightlessBox);
    expect(nameInput.value).toBe('Draft Bag');
    expect(weightlessBox.checked).toBe(false);

    // Closing the sheet restores focus to Add container and resets draft form state.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(addBtn);

    fireEvent.click(addBtn);
    expect((screen.getByLabelText('Custom container name') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Weightless/) as HTMLInputElement).checked).toBe(true);
  });

  it('defensively ignores malformed containers including null and reserved ids', () => {
    const malformed = [
      null,
      { id: 'stored', name: 'Hijack Stored', weightless: true },
      { id: '__backpack__', name: 'Hijack Backpack', weightless: true },
      { id: '', name: 'Empty ID', weightless: true },
      { id: 'valid-1', name: 'Handy Haversack', weightless: 'yes' },
      { id: 'valid-1', name: 'Duplicate ID', weightless: true },
    ] as unknown as CharacterDoc['containers'];

    renderStateful(
      [
        {
          id: 'rope',
          ref: { name: 'Hempen Rope', source: 'PHB' },
          qty: 1,
          equipped: false,
          attuned: false,
          location: 'valid-1',
        },
      ],
      malformed,
    );

    expect(screen.getByRole('heading', { name: 'Handy Haversack' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Hijack Stored' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Hijack Backpack' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Duplicate ID' })).toBeNull();
    // Non-boolean `weightless: 'yes'` is treated strictly as carried (false).
    expect(screen.getByText('carrying 10 lb')).toBeTruthy();
  });
});
