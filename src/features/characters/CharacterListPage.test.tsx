// @vitest-environment jsdom
// UX-001: a draft left in the wizard was invisible from the roster. The only
// way back was the wizard tile, and the only way to drop it was to close the
// tab, so the roster now names it and offers Resume and Discard.
// DS-001: the roster's card is one link with its actions beside it, and one
// primary New character holds both ways to make a character.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { LONG_PRESS_MS } from '@/lib/useLongPress';
import { askChoice, askText } from '@/ui/dialogs';
import { namelessControls } from '../../../tests-fixtures/a11y';

const live = vi.hoisted(() => ({ characters: [] as unknown[] }));
const repo = vi.hoisted(() => ({
  put: vi.fn(() => Promise.resolve()),
  save: vi.fn(async () => ({ status: 'saved' as const, revision: 'r1' })),
  patchMeta: vi.fn(async () => true),
}));

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: () => ({ characters: live.characters, errors: [] }),
}));
vi.mock('@/data5e/hooks', () => ({
  useRegistryState: () => ({ registry: null, status: 'loading' }),
}));
vi.mock('@/db/characterRepo', () => ({ characterRepo: repo }));
vi.mock('@/db/homebrewRepo', () => ({ homebrewRepo: {} }));
vi.mock('@/ui/dialogs', () => ({
  askChoice: vi.fn(),
  askConfirm: vi.fn(),
  askText: vi.fn(),
}));

import { readDraft, writeDraft } from '@/features/creator/draft';
import { noticeStore } from '@/stores/notices';
import { Component as CharacterListPage } from './CharacterListPage';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  live.characters = [];
  vi.mocked(askChoice).mockReset();
  vi.mocked(askText).mockReset();
  repo.put.mockClear();
  repo.save.mockClear();
  repo.patchMeta.mockReset();
  repo.patchMeta.mockResolvedValue(true);
  noticeStore.setState({ notice: null, seq: 0 });
  vi.useRealTimers();
});

// One doc copied, so its timestamps match wherever it is compared.
const ARIA: CharacterDoc = (() => {
  const doc = newCharacterDoc('hero-1', 'Aria', 't');
  doc.classes = [{ ref: { name: 'Fighter', source: 'TST' }, levels: 3, hp: ['avg'] }];
  doc.race = { name: 'Elf', source: 'TST' };
  return doc;
})();

function seedAria() {
  writeDraft(
    { doc: structuredClone(ARIA), bundleChoices: { 'class:0': 'b' }, slotPicks: {} },
    'abilities',
  );
}

function renderRoster() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <CharacterListPage /> },
      { path: '/create', element: <p>Creator</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

/** A finger (or a mouse) going down on `el`, at the origin. */
function press(el: Element, pointerType = 'touch') {
  fireEvent.pointerDown(el, { pointerType, isPrimary: true, clientX: 0, clientY: 0 });
}

describe('New character', () => {
  it('is the one primary action, and asks which way to make the character', async () => {
    const router = renderRoster();
    const create = screen.getByRole('button', { name: 'New character' });
    expect(create.getAttribute('aria-haspopup')).toBe('dialog');

    vi.mocked(askChoice).mockResolvedValueOnce('wizard');
    fireEvent.click(create);
    expect(vi.mocked(askChoice).mock.calls[0]?.[0]).toEqual({
      title: 'New character',
      options: [
        { id: 'wizard', label: 'Guided wizard', hint: 'Step by step' },
        { id: 'blank', label: 'Blank sheet', hint: 'Change anything' },
      ],
    });
    await screen.findByText('Creator');
    expect(router.state.location.pathname).toBe('/create');
  });

  it('makes a blank sheet and opens it in Build', async () => {
    const router = createMemoryRouter(
      [
        { path: '/', element: <CharacterListPage /> },
        { path: '/c/:id/build', element: <p>Build</p> },
      ],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);
    vi.mocked(askChoice).mockResolvedValueOnce('blank');
    fireEvent.click(screen.getByRole('button', { name: 'New character' }));
    await screen.findByText('Build');
    expect(repo.put).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toMatch(/^\/c\/[^/]+\/build$/);
  });

  it('makes nothing when the choice is dismissed', async () => {
    const router = renderRoster();
    vi.mocked(askChoice).mockResolvedValueOnce(null);
    fireEvent.click(screen.getByRole('button', { name: 'New character' }));
    await waitFor(() => expect(askChoice).toHaveBeenCalledOnce());
    expect(repo.put).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/');
  });

  it('filters character imports to JSON files and labels the Import button clearly', () => {
    renderRoster();
    const importBtn = screen.getByRole('button', { name: 'Import a character file' });
    expect(importBtn.textContent).toContain('Import');
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput?.getAttribute('accept')).toBe('.json,application/json');
  });
});

describe('a character card', () => {
  it('says a species and a missing class as a phrase', () => {
    live.characters = [{ ...ARIA, classes: [] }];
    renderRoster();
    expect(screen.getByRole('link', { name: /^Aria\b/ }).textContent).toContain(
      'Elf, no class yet',
    );
  });

  it('names the species with its subrace, as a player says it', () => {
    live.characters = [{ ...ARIA, subrace: { name: 'High', source: 'TST' } }];
    renderRoster();
    expect(screen.getByRole('link', { name: /^Aria\b/ }).textContent).toContain(
      'High Elf Fighter 3',
    );
  });

  it('is one link to the character, with its actions as a button beside it', () => {
    live.characters = [ARIA];
    renderRoster();
    expect(namelessControls()).toEqual([]);
    const link = screen.getByRole('link', { name: /^Aria\b/ });
    expect(link.getAttribute('href')).toBe('/c/hero-1');
    expect(link.textContent).toContain('Elf Fighter 3');
    const actions = screen.getByRole('button', { name: 'Actions for Aria' });
    // Never inside the link: a button in a link is two controls in one.
    expect(link.contains(actions)).toBe(false);
    expect(actions.closest('a')).toBeNull();

    fireEvent.click(actions);
    expect(vi.mocked(askChoice).mock.calls[0]?.[0]).toMatchObject({ title: 'Aria' });
  });

  it('opens its actions on a long press, without opening the character', () => {
    vi.useFakeTimers();
    live.characters = [ARIA];
    const router = renderRoster();
    const link = screen.getByRole('link', { name: /^Aria\b/ });
    const actions = screen.getByRole('button', { name: 'Actions for Aria' });

    press(link);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 1));
    expect(askChoice).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(vi.mocked(askChoice).mock.calls[0]?.[0]).toMatchObject({ title: 'Aria' });
    // The sheet will hand focus back to the button the hold stands in for.
    expect(document.activeElement).toBe(actions);

    // The lift's click is not a tap on the card.
    fireEvent.pointerUp(link);
    fireEvent.click(link, { detail: 1 });
    expect(router.state.location.pathname).toBe('/');

    // The next tap is.
    press(link);
    fireEvent.pointerUp(link);
    fireEvent.click(link, { detail: 1 });
    expect(router.state.location.pathname).toBe('/c/hero-1');
  });

  it('duplicates a character from its overflow menu and announces the copy', async () => {
    live.characters = [ARIA];
    renderRoster();
    vi.mocked(askChoice).mockResolvedValueOnce('duplicate');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Aria' }));
    await waitFor(() => expect(repo.save).toHaveBeenCalledOnce());
    expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Aria (copy)' }), {
      kind: 'absent',
    });
    expect(noticeStore.getState().notice?.title).toBe('Duplicated as Aria (copy)');
  });

  it('renders an avatar image instead of initials when avatar is a data:image/ URL', () => {
    const avatar = 'data:image/png;base64,iVBORw0KGgo=';
    live.characters = [
      { ...ARIA, id: 'with-avatar', name: 'Aria', avatar },
      { ...ARIA, id: 'bad-avatar', name: 'Bram', avatar: 'https://example.com/evil.png' },
    ];
    renderRoster();
    const ariaLink = screen.getByRole('link', { name: /^Aria\b/ });
    const img = ariaLink.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe(avatar);
    expect(img?.getAttribute('alt')).toBe('');

    const bramLink = screen.getByRole('link', { name: /^Bram\b/ });
    expect(bramLink.querySelector('img')).toBeNull();
    expect(bramLink.textContent).toContain('B');
  });
});

describe('roster filter', () => {
  function hero(id: string, name: string, race: string, cls: string, subrace?: string) {
    const doc = newCharacterDoc(id, name, 't');
    doc.race = { name: race, source: 'TST' };
    if (subrace !== undefined) doc.subrace = { name: subrace, source: 'TST' };
    doc.classes = [{ ref: { name: cls, source: 'TST' }, levels: 2, hp: ['avg'] }];
    return doc;
  }

  const THREE = [
    hero('h1', 'Aria', 'Elf', 'Fighter', 'High'),
    hero('h2', 'Bram', 'Dwarf', 'Cleric', 'Hill'),
    hero('h3', 'Cora', 'Halfling', 'Rogue'),
  ];

  it('stays hidden with fewer than 3 characters', () => {
    live.characters = THREE.slice(0, 2);
    renderRoster();
    expect(screen.queryByPlaceholderText('Filter characters…')).toBeNull();
  });

  it('filters by name, species, and class when 3+ characters exist, with clear and empty status', () => {
    live.characters = THREE;
    renderRoster();
    expect(namelessControls()).toEqual([]);

    const input = screen.getByPlaceholderText('Filter characters…') as HTMLInputElement;
    expect(screen.queryByRole('button', { name: 'Clear filter' })).toBeNull();

    // Filter by species/subrace
    fireEvent.change(input, { target: { value: 'hill dwarf' } });
    expect(screen.getByRole('link', { name: /^Bram\b/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Aria\b/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Cora\b/ })).toBeNull();

    // Filter by class
    fireEvent.change(input, { target: { value: 'rogue' } });
    expect(screen.getByRole('link', { name: /^Cora\b/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Bram\b/ })).toBeNull();

    // Filter with no matches shows accessible status
    fireEvent.change(input, { target: { value: 'wizard' } });
    expect(screen.queryByRole('link', { name: /^Aria\b/ })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('No characters match "wizard".');

    // Clear button resets filter, restores all cards, and refocuses input
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole('link', { name: /^Aria\b/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Bram\b/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Cora\b/ })).toBeTruthy();
  });
});

describe('the unfinished draft card', () => {
  it('names the draft and resumes it on the step it was left on', async () => {
    seedAria();
    const router = renderRoster();
    expect(screen.getByText('Unfinished character: Aria (Fighter 3, Elf)')).toBeTruthy();
    expect(namelessControls()).toEqual([]);
    const resume = screen.getByRole('link', { name: 'Resume' });
    expect(resume.getAttribute('href')).toBe('/create?step=abilities');

    fireEvent.click(resume);
    await screen.findByText('Creator');
    // The player chose to resume, so the wizard need not say it is continuing.
    expect(router.state.location.state).toEqual({ creatorResume: true });
  });

  it('discards the draft with an undo that puts all of it back', () => {
    seedAria();
    const before = readDraft();
    renderRoster();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(readDraft()).toBeNull();
    expect(screen.queryByText(/Unfinished character/)).toBeNull();
    expect(screen.getAllByRole('status').map((s) => s.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Discarded draft Aria')]),
    );
    // Discard went with its card; focus goes to the undo, not the page body.
    const undoButton = screen.getByRole('button', { name: 'Undo: Discarded draft Aria' });
    expect(document.activeElement).toBe(undoButton);

    fireEvent.click(undoButton);
    expect(readDraft()).toEqual(before);
    expect(screen.getByText('Unfinished character: Aria (Fighter 3, Elf)')).toBeTruthy();
  });

  it('is not there without a draft, or for one with nothing in it', () => {
    renderRoster();
    expect(screen.queryByText(/Unfinished character/)).toBeNull();
    // No undo line, the only status region the roster mounts; the import
    // line is a plain visual (A11Y-002), and empty.
    expect(screen.queryAllByRole('status')).toHaveLength(0);
    expect(document.querySelector('[data-import-status]')?.textContent).toBe('');
    cleanup();

    writeDraft({ doc: newCharacterDoc('hero-2', '', 't'), bundleChoices: {}, slotPicks: {} });
    renderRoster();
    expect(screen.queryByText(/Unfinished character/)).toBeNull();
    expect(screen.getByRole('button', { name: 'New character' })).toBeTruthy();
  });
});

describe('roster pinning and campaign filters', () => {
  it('sorts pinned characters first, filters by campaign chips, and updates pin/campaign via actions', async () => {
    const a = { ...ARIA, id: 'h1', name: 'Aria', campaign: 'Curse of Strahd' };
    const b = { ...ARIA, id: 'h2', name: 'Bram', pinned: true, campaign: 'Waterdeep' };
    const c = { ...ARIA, id: 'h3', name: 'Cora', campaign: 'Curse of Strahd' };
    live.characters = [a, b, c];
    renderRoster();
    expect(namelessControls()).toEqual([]);

    // Pinned Bram appears first despite being second in the source array.
    const links = screen.getAllByRole('link');
    expect(links[0]?.getAttribute('href')).toBe('/c/h2');
    expect(links[0]?.textContent).toContain('Bram');
    expect(links[0]?.textContent).toContain('Waterdeep');

    // Campaign filter chips narrow to Curse of Strahd.
    fireEvent.click(screen.getByRole('button', { name: 'Curse of Strahd, 2' }));
    expect(screen.queryByRole('link', { name: /^Bram\b/ })).toBeNull();
    expect(screen.getByRole('link', { name: /^Aria\b/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Cora\b/ })).toBeTruthy();

    // Pin action calls patchMeta({ pinned: true }).
    vi.mocked(askChoice).mockResolvedValueOnce('pin');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Aria' }));
    await waitFor(() => expect(repo.patchMeta).toHaveBeenCalledWith('h1', { pinned: true }));
    expect(noticeStore.getState().notice).toMatchObject({
      title: 'Pinned Aria to top',
      tone: 'good',
    });

    // Unpin action calls patchMeta({ pinned: false }).
    fireEvent.click(screen.getByRole('button', { name: 'All, 3' }));
    vi.mocked(askChoice).mockResolvedValueOnce('pin');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Bram' }));
    await waitFor(() => expect(repo.patchMeta).toHaveBeenCalledWith('h2', { pinned: false }));
    expect(noticeStore.getState().notice).toMatchObject({
      title: 'Unpinned Bram',
      tone: 'good',
    });

    // Set campaign action calls patchMeta({ campaign: '...' }).
    vi.mocked(askChoice).mockResolvedValueOnce('campaign');
    vi.mocked(askText).mockResolvedValueOnce('Icewind Dale');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Aria' }));
    await waitFor(() =>
      expect(repo.patchMeta).toHaveBeenCalledWith('h1', { campaign: 'Icewind Dale' }),
    );
    expect(noticeStore.getState().notice).toMatchObject({
      title: 'Campaign set to Icewind Dale',
      tone: 'good',
    });

    // Clearing campaign calls patchMeta({ campaign: '' }).
    vi.mocked(askChoice).mockResolvedValueOnce('campaign');
    vi.mocked(askText).mockResolvedValueOnce('   ');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Bram' }));
    await waitFor(() => expect(repo.patchMeta).toHaveBeenCalledWith('h2', { campaign: '' }));
    expect(noticeStore.getState().notice).toMatchObject({
      title: 'Cleared campaign for Bram',
      tone: 'good',
    });
  });

  it('skips patchMeta on a no-op campaign submit and skips success toasts when patchMeta returns false', async () => {
    const a = { ...ARIA, id: 'h1', name: 'Aria', campaign: 'Curse of Strahd' };
    live.characters = [a];
    renderRoster();

    // Re-submitting the same campaign (even with surrounding spaces) is a no-op.
    vi.mocked(askChoice).mockResolvedValueOnce('campaign');
    vi.mocked(askText).mockResolvedValueOnce('  Curse of Strahd  ');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Aria' }));
    await waitFor(() => expect(askText).toHaveBeenCalledOnce());
    expect(repo.patchMeta).not.toHaveBeenCalled();

    // Missing record (patchMeta -> false) does not show a tone:'good' toast.
    repo.patchMeta.mockResolvedValueOnce(false);
    vi.mocked(askChoice).mockResolvedValueOnce('pin');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Aria' }));
    await waitFor(() => expect(repo.patchMeta).toHaveBeenCalledWith('h1', { pinned: true }));
    expect(noticeStore.getState().notice?.tone).not.toBe('good');

    noticeStore.setState({ notice: null, seq: 0 });
    repo.patchMeta.mockResolvedValueOnce(false);
    vi.mocked(askChoice).mockResolvedValueOnce('campaign');
    vi.mocked(askText).mockResolvedValueOnce('Waterdeep');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Aria' }));
    await waitFor(() =>
      expect(repo.patchMeta).toHaveBeenCalledWith('h1', { campaign: 'Waterdeep' }),
    );
    expect(noticeStore.getState().notice?.tone).not.toBe('good');
  });

  it('supports a campaign literally named "all", merges campaigns case-insensitively, and names both filters when empty', () => {
    const a = { ...ARIA, id: 'h1', name: 'Aria', campaign: 'Curse of Strahd' };
    const b = { ...ARIA, id: 'h2', name: 'Bram', campaign: 'curse of strahd' };
    const c = { ...ARIA, id: 'h3', name: 'Cora', campaign: 'all' };
    live.characters = [a, b, c];
    renderRoster();

    // "All" sentinel and literal "all" campaign are distinct chips.
    expect(screen.getByRole('button', { name: 'All, 3', pressed: true })).toBeTruthy();
    const literalAll = screen.getByRole('button', { name: 'all, 1', pressed: false });
    fireEvent.click(literalAll);
    expect(screen.getByRole('link', { name: /^Cora\b/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Aria\b/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Bram\b/ })).toBeNull();

    // Case-insensitive grouping preserves first-seen casing and matches both characters.
    fireEvent.click(screen.getByRole('button', { name: 'Curse of Strahd, 2' }));
    expect(screen.getByRole('link', { name: /^Aria\b/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Bram\b/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Cora\b/ })).toBeNull();

    // Combined search + campaign filter empty message includes the campaign display label.
    fireEvent.change(screen.getByPlaceholderText('Filter characters…'), {
      target: { value: 'wizard' },
    });
    expect(screen.getByRole('status').textContent).toBe(
      'No characters match "wizard" in "Curse of Strahd".',
    );
  });

  it('resets the active campaign filter when the last character in that campaign disappears', async () => {
    const a = { ...ARIA, id: 'h1', name: 'Aria', campaign: 'Waterdeep' };
    const b = { ...ARIA, id: 'h2', name: 'Bram', campaign: 'Barovia' };
    live.characters = [a, b];

    const view = render(
      <MemoryRouter>
        <CharacterListPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Waterdeep, 1' }));
    expect(screen.queryByRole('link', { name: /^Bram\b/ })).toBeNull();

    // Remove Aria (last Waterdeep character); filter resets to All.
    live.characters = [b];
    view.rerender(
      <MemoryRouter>
        <CharacterListPage />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'All, 1', pressed: true })).toBeTruthy(),
    );
    expect(screen.getByRole('link', { name: /^Bram\b/ })).toBeTruthy();

    // Later adding a character in Waterdeep again must NOT unexpectedly snap back to Waterdeep.
    const c = { ...ARIA, id: 'h3', name: 'Cora', campaign: 'Waterdeep' };
    live.characters = [b, c];
    view.rerender(
      <MemoryRouter>
        <CharacterListPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'All, 2', pressed: true })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Bram\b/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Cora\b/ })).toBeTruthy();
  });
});
