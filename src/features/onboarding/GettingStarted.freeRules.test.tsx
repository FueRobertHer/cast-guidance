// @vitest-environment jsdom
import 'fake-indexeddb/auto';
// A fresh install starts with the free rules: once the game data is in, the
// getting-started card says so, and where all game data is.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SCOPE_KEY } from '@/data5e/contentScopeSetting';
import { db } from '@/db/db';
import { useContentScope } from '@/stores/contentScope';
import { dataStatusStore } from '@/stores/dataStatus';
import { onboardingStore } from '@/stores/onboarding';

const loader = vi.hoisted(() => ({
  verifyFullOffline: vi.fn(() => Promise.resolve({ cached: 48, total: 48 })),
}));
vi.mock('@/data5e/loader', () => loader);

import { FREE_RULES_START_TEXT, GettingStarted } from './GettingStarted';

/** The stored scope once it is read, so a test can tell "nothing" from "not yet". */
function ScopeRead() {
  const setting = useContentScope();
  return <output>{setting === undefined ? 'reading' : setting.scope}</output>;
}

function renderCard() {
  render(
    <MemoryRouter>
      <GettingStarted />
      <ScopeRead />
    </MemoryRouter>,
  );
}

/** The game data item, found by its title. */
function gameData(): HTMLElement {
  const li = screen.getByRole('heading', { name: 'Game data saved' }).closest('li');
  if (li === null) throw new Error('no game data item');
  return li;
}

beforeEach(async () => {
  await db.settings.clear();
  dataStatusStore.setState({ phase: 'done', filesDone: 0, filesTotal: 0, error: undefined });
});

afterEach(() => {
  cleanup();
  onboardingStore.setState({ dismissed: false });
  dataStatusStore.setState({ phase: 'idle', filesDone: 0, filesTotal: 0, failedTag: undefined });
});

describe('the getting-started card under the free rules', () => {
  it('says a fresh install shows the free rules, and where all game data is', async () => {
    renderCard();
    expect(FREE_RULES_START_TEXT).toBe(
      'The app shows the free rules; all game data is in Settings, Game content.',
    );
    await waitFor(() =>
      expect(gameData().textContent).toContain(
        `Downloaded and kept on this device. ${FREE_RULES_START_TEXT}`,
      ),
    );
  });

  it('says nothing of the free rules with all game data on', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
    renderCard();
    await screen.findByText('full');
    expect(gameData().textContent).toContain('Downloaded and kept on this device.');
    expect(gameData().textContent).not.toContain(FREE_RULES_START_TEXT);
  });
});
