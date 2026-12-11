// @vitest-environment jsdom
import 'fake-indexeddb/auto';
// The one-time question a device that held the game data before the free
// rules were the default is asked: nothing changes until it is answered, and
// either answer is stored as the player's choice.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SCOPE_KEY, readContentScope } from '@/data5e/contentScopeSetting';
import { getRevision } from '@/data5e/landing';
import { db } from '@/db/db';
import { getAnnouncerState, resetAnnouncer } from '@/stores/announcer';
import { useContentScope } from '@/stores/contentScope';
import { noticeStore } from '@/stores/notices';
import {
  FREE_RULES_CHOICE,
  FREE_RULES_CHOSEN_TEXT,
  FreeRulesChoiceBanner,
} from './FreeRulesChoiceBanner';

const spoken = () => getAnnouncerState().messages.map((m) => m.text);

/** The landing revision when the test began: a choice has every registry reader read again. */
let revision = 0;
const readsAgain = () => getRevision() - revision;

beforeEach(async () => {
  await db.settings.clear();
  resetAnnouncer();
  revision = getRevision();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetAnnouncer();
});

/** The stored scope once it is read, so a test can tell "nothing" from "not yet". */
function ScopeRead() {
  const setting = useContentScope();
  return <output>{setting === undefined ? 'reading' : setting.scope}</output>;
}

function renderBanner() {
  render(
    <>
      <h1 tabIndex={-1}>Characters</h1>
      <FreeRulesChoiceBanner />
      <ScopeRead />
    </>,
  );
}

const pending = () =>
  db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full', pending: true } });

describe('the free rules choice', () => {
  it('asks while the choice is pending, and changes nothing until it is answered', async () => {
    await pending();
    renderBanner();
    expect((await screen.findByText(FREE_RULES_CHOICE.text)).textContent).toBe(
      'Cast Guidance now starts with the free rules. This device already has all game data. Keep it, or switch?',
    );
    expect(screen.getByRole('button', { name: 'Keep all game data' })).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Use the free rules' })).not.toBeNull();
    expect(screen.getByRole('status').textContent).toBe('full');
    expect(await readContentScope()).toEqual({ scope: 'full', pending: true });
    expect(readsAgain()).toBe(0);
  });

  it.each([
    ['nothing stored, the free rules', undefined, 'srd'],
    ['the free rules chosen', { scope: 'srd', chosenAt: '2026-12-11T10:00:00.000Z' }, 'srd'],
    ['all game data chosen', { scope: 'full', chosenAt: '2026-12-11T10:00:00.000Z' }, 'full'],
  ])('asks nothing with %s', async (_, value, shown) => {
    if (value !== undefined) await db.settings.put({ key: CONTENT_SCOPE_KEY, value });
    renderBanner();
    await screen.findByText(shown);
    expect(screen.queryByText(FREE_RULES_CHOICE.text)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps all game data as the player`s choice, says so, and goes', async () => {
    await pending();
    renderBanner();
    fireEvent.click(await screen.findByRole('button', { name: FREE_RULES_CHOICE.keep }));
    await waitFor(() => expect(screen.queryByText(FREE_RULES_CHOICE.text)).toBeNull());
    const stored = await readContentScope();
    expect(stored.scope).toBe('full');
    expect(stored).not.toHaveProperty('pending');
    expect(typeof stored.chosenAt).toBe('string');
    expect(readsAgain()).toBe(1);
    expect(spoken()).toEqual([FREE_RULES_CHOSEN_TEXT.full]);
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Characters'));
  });

  it('switches to the free rules, without asking first', async () => {
    await pending();
    renderBanner();
    fireEvent.click(await screen.findByRole('button', { name: FREE_RULES_CHOICE.free }));
    await screen.findByText('srd');
    expect(screen.queryByText(FREE_RULES_CHOICE.text)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const stored = await readContentScope();
    expect(stored.scope).toBe('srd');
    expect(stored).not.toHaveProperty('pending');
    expect(readsAgain()).toBe(1);
    expect(spoken()).toEqual([FREE_RULES_CHOSEN_TEXT.srd]);
  });

  it('stores one answer for two taps', async () => {
    await pending();
    renderBanner();
    const put = vi.spyOn(db.settings, 'put');
    const keep = await screen.findByRole('button', { name: FREE_RULES_CHOICE.keep });
    const free = screen.getByRole('button', { name: FREE_RULES_CHOICE.free });
    fireEvent.click(keep);
    fireEvent.click(free);
    await waitFor(() => expect(screen.queryByText(FREE_RULES_CHOICE.text)).toBeNull());
    expect(put).toHaveBeenCalledTimes(1);
    expect((await readContentScope()).scope).toBe('full');
  });

  it('says so when the answer cannot be stored, and still asks', async () => {
    await pending();
    renderBanner();
    vi.spyOn(db.settings, 'put').mockRejectedValueOnce(new Error('disk said no'));
    fireEvent.click(await screen.findByRole('button', { name: FREE_RULES_CHOICE.free }));
    await waitFor(() =>
      expect(noticeStore.getState().notice).toMatchObject({
        title: 'Use the free rules failed',
        detail: 'disk said no',
      }),
    );
    await act(() => Promise.resolve());
    expect(screen.getByText(FREE_RULES_CHOICE.text)).not.toBeNull();
    expect(await readContentScope()).toEqual({ scope: 'full', pending: true });
    expect(readsAgain()).toBe(0);
    // And a second try is heard.
    fireEvent.click(screen.getByRole('button', { name: FREE_RULES_CHOICE.free }));
    await screen.findByText('srd');
  });
});
