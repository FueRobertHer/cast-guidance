// @vitest-environment jsdom
// The dialog sheet's code loads apart from the entry chunk (ARCH-16). The host
// fetches it once the page is up, so the first ask is drawn at once, as it was
// when the sheet was in the entry chunk.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { askConfirm, DialogHost, loadDialogFrame } from './dialogs';

/** How often the sheet's code was loaded. */
const code = vi.hoisted(() => ({ loads: 0 }));

vi.mock('./DialogFrame', async (importOriginal) => {
  code.loads++;
  return importOriginal();
});

// jsdom has no matchMedia and the drawer asks for one on mount.
beforeAll(() => {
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
});

afterEach(cleanup);

describe('the dialog sheet, loaded on demand', () => {
  it('loads once the page is up, and then draws the first ask at once', async () => {
    render(<DialogHost />);
    // Not with the page's first render: once the browser is idle.
    expect(code.loads).toBe(0);
    await vi.waitFor(() => expect(code.loads).toBe(1), { timeout: 5000 });
    await loadDialogFrame();

    let answer: Promise<boolean> = Promise.resolve(true);
    act(() => {
      answer = askConfirm({ title: 'Delete it?' });
    });
    // In the same render as the ask: no wait for the sheet to show.
    expect(screen.getByRole('dialog', { name: 'Delete it?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(answer).resolves.toBe(false);
    expect(code.loads).toBe(1);
  });
});
