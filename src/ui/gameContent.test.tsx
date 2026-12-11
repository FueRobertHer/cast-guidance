// @vitest-environment jsdom
import 'fake-indexeddb/auto';
// The one line every picker and the library show while only the free rules
// are, and the tag a row gets for a spell or an item they leave out.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONTENT_SCOPE_KEY } from '@/data5e/contentScopeSetting';
import { db } from '@/db/db';
import { useContentScope } from '@/stores/contentScope';
import {
  FREE_RULES_NOTE,
  FreeRulesNote,
  NOT_IN_FREE_RULES,
  NotInFreeRulesTag,
} from './gameContent';

beforeEach(async () => {
  await db.settings.clear();
});

afterEach(cleanup);

/** The stored scope once it is read, so a test can tell "nothing" from "not yet". */
function ScopeRead() {
  return <span>{useContentScope()?.scope ?? 'reading'}</span>;
}

describe('FreeRulesNote', () => {
  it('says the free rules are showing, and where the rest is', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'srd' } });
    render(<FreeRulesNote className="px-1" />);
    const line = await screen.findByText(FREE_RULES_NOTE);
    expect(line.textContent).toBe('Showing the free rules. More in Settings, Game content.');
    expect(line.className).toContain('px-1');
  });

  it('says nothing under all game data', async () => {
    await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
    render(
      <>
        <FreeRulesNote />
        <ScopeRead />
      </>,
    );
    await screen.findByText('full');
    expect(screen.queryByText(FREE_RULES_NOTE)).toBeNull();
  });
});

describe('NotInFreeRulesTag', () => {
  it('reads as what it is', () => {
    render(<NotInFreeRulesTag />);
    expect(screen.getByText(NOT_IN_FREE_RULES).textContent).toBe('Not in the free rules');
  });
});
