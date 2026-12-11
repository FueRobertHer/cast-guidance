// @vitest-environment jsdom
import 'fake-indexeddb/auto';
// Settings' About credits the free rules: both SRD statements always, and
// under all game data a line saying the rest is not under their license.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONTENT_SCOPE_KEY } from '@/data5e/contentScopeSetting';
import { db } from '@/db/db';
import { chooseContentScope } from '@/stores/contentScope';
import { ALL_GAME_DATA_NOTE, SRD_ATTRIBUTIONS } from './attribution';
import { ContentAttribution } from './ContentAttribution';

beforeEach(async () => {
  await db.settings.clear();
});

afterEach(() => {
  cleanup();
});

/** The paragraphs shown, word for word. */
const paragraphs = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('p'), (p) => p.textContent);

/** Let the stored scope's read answer, so a line that waits on it has had its chance. */
async function settled() {
  await act(async () => {
    await db.settings.get(CONTENT_SCOPE_KEY);
  });
}

describe('the content attribution in About', () => {
  it('shows both SRD statements, and nothing more, under the free rules', async () => {
    const { container } = render(<ContentAttribution />);
    await settled();
    expect(paragraphs(container)).toEqual([...SRD_ATTRIBUTIONS]);
    expect(screen.queryByText(ALL_GAME_DATA_NOTE)).toBeNull();
  });

  it('adds the line about other published books under all game data', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
    const { container } = render(<ContentAttribution />);
    await waitFor(() =>
      expect(paragraphs(container)).toEqual([...SRD_ATTRIBUTIONS, ALL_GAME_DATA_NOTE]),
    );
  });

  it('adds it on an upgraded device that still shows all game data until its player answers', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full', pending: true } });
    render(<ContentAttribution />);
    expect(await screen.findByText(ALL_GAME_DATA_NOTE)).toBeTruthy();
  });

  it('follows a switch made while it is on screen, both ways', async () => {
    const { container } = render(<ContentAttribution />);
    await settled();
    await act(() => chooseContentScope('full'));
    expect(await screen.findByText(ALL_GAME_DATA_NOTE)).toBeTruthy();
    await act(() => chooseContentScope('srd'));
    await waitFor(() => expect(screen.queryByText(ALL_GAME_DATA_NOTE)).toBeNull());
    expect(paragraphs(container)).toEqual([...SRD_ATTRIBUTIONS]);
  });
});
