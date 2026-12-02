// @vitest-environment jsdom
// Where the roll toast's code cannot load (offline on a first visit), the app
// goes on without the toast, rather than showing its error page everywhere.
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LazyRollToast } from './LazyRollToast';

vi.mock('./RollToast', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

describe('LazyRollToast, its code not loading', () => {
  it('renders nothing in its place and leaves the page beside it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <div>
        <p>The page</p>
        <LazyRollToast />
      </div>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(screen.getByText('The page')).toBeTruthy();
    vi.restoreAllMocks();
  });
});
