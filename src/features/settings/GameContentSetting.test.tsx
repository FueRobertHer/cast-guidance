// @vitest-environment jsdom
import 'fake-indexeddb/auto';
// Settings' "Game content": the free rules or all game data. Turning all game
// data on asks first; going back to the free rules does not.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SCOPE_KEY, readContentScope } from '@/data5e/contentScopeSetting';
import { getRevision } from '@/data5e/landing';
import { db } from '@/db/db';
import { DialogHost, loadDialogFrame } from '@/ui/dialogs';
import { GAME_CONTENT_TEXT, GameContentSetting } from './GameContentSetting';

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

/** The landing revision when the test began: a switch has every registry reader read again. */
let revision = 0;
const readsAgain = () => getRevision() - revision;

beforeEach(async () => {
  await db.settings.clear();
  revision = getRevision();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderSetting() {
  render(
    <>
      <GameContentSetting />
      <DialogHost />
    </>,
  );
}

const segment = (name: string) => screen.getByRole('button', { name });
const pressed = (name: string) => segment(name).getAttribute('aria-pressed');

/** Wait until the stored scope shows as the pressed segment. */
async function showing(name: 'Free rules' | 'All game data') {
  await waitFor(() => expect(pressed(name)).toBe('true'));
}

describe('the Game content setting', () => {
  it('offers the two choices, says what they mean, and shows the free rules until one is made', async () => {
    renderSetting();
    const group = screen.getByRole('group', { name: 'Game content' });
    expect(group.getAttribute('aria-describedby')).not.toBeNull();
    expect(document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      GAME_CONTENT_TEXT,
    );
    await showing('Free rules');
    expect(pressed('All game data')).toBe('false');
  });

  it('goes to the free rules without asking, and has the registry read again', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
    renderSetting();
    await showing('All game data');
    fireEvent.click(segment('Free rules'));
    await showing('Free rules');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await readContentScope()).scope).toBe('srd');
    expect(readsAgain()).toBe(1);
  });

  it('keeps a tap on the free rules made before the stored choice is read', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
    renderSetting();
    fireEvent.click(segment('Free rules'));
    await waitFor(async () => expect((await readContentScope()).scope).toBe('srd'));
    await showing('Free rules');
  });

  it('asks before turning all game data on, and Not now leaves the free rules', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'srd' } });
    renderSetting();
    await showing('Free rules');
    fireEvent.click(segment('All game data'));

    const dialog = await screen.findByRole('dialog', { name: 'Turn on all game data?' });
    expect(dialog.textContent).toContain(
      'This shows content from published books that is not free to share. Only turn it on for books you own. You can switch back any time; your characters keep everything.',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(pressed('Free rules')).toBe('true');
    expect((await readContentScope()).scope).toBe('srd');
    expect(readsAgain()).toBe(0);
  });

  it('turns all game data on once confirmed', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'srd' } });
    renderSetting();
    await showing('Free rules');
    fireEvent.click(segment('All game data'));
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    await showing('All game data');
    expect((await readContentScope()).scope).toBe('full');
    expect(readsAgain()).toBe(1);
  });

  it('does nothing for the choice already made', async () => {
    renderSetting();
    await showing('Free rules');
    fireEvent.click(segment('Free rules'));
    await act(() => Promise.resolve());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await db.settings.get(CONTENT_SCOPE_KEY)).toBe(undefined);
  });

  it('says so when the choice cannot be stored, and keeps the one before', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
    renderSetting();
    await showing('All game data');
    vi.spyOn(db.settings, 'put').mockRejectedValueOnce(new Error('disk said no'));
    fireEvent.click(segment('Free rules'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not change it: disk said no',
    );
    expect(pressed('All game data')).toBe('true');
    expect(readsAgain()).toBe(0);
  });
});
