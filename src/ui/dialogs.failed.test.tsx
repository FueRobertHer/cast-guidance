// @vitest-environment jsdom
// Where the dialog sheet's code cannot load (offline on a first visit, before
// the service worker has it), an ask is answered as dismissed and a notice
// says why, rather than leaving the ask waiting forever; the next ask loads
// the code again, and is drawn once it lands.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { noticeStore } from '@/stores/notices';
import { askChoice, askConfirm, DialogHost } from './dialogs';

/** Whether loading the sheet's code fails. */
const code = vi.hoisted(() => ({ fails: true }));

vi.mock('./DialogFrame', async (importOriginal) => {
  if (code.fails) throw new Error('Failed to fetch dynamically imported module');
  return importOriginal();
});

// The page never goes idle here, so only an ask loads the sheet's code.
vi.mock('@/lib/idle', () => ({ runWhenIdle: () => undefined }));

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

describe('the dialog sheet, its code not loading', () => {
  it('answers the ask as dismissed and says why, then loads again for the next ask', async () => {
    render(
      <>
        <button type="button">Opener</button>
        <DialogHost />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();

    let confirmed: Promise<boolean> = Promise.resolve(true);
    act(() => {
      confirmed = askConfirm({ title: 'Delete it?', danger: true });
    });
    // As Cancel: nothing destructive goes ahead, and nothing waits forever.
    await expect(confirmed).resolves.toBe(false);
    expect(noticeStore.getState().notice).toMatchObject({
      title: 'That did not open',
      tone: 'warn',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);

    code.fails = false;
    let picked: Promise<string | null> = Promise.resolve(null);
    act(() => {
      picked = askChoice({ title: 'New character', options: [{ id: 'blank', label: 'Blank' }] });
    });
    // Asked before the code is here: drawn once it lands.
    expect(screen.queryByRole('dialog')).toBeNull();
    await screen.findByRole('dialog', { name: 'New character' }, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Blank' }));
    await expect(picked).resolves.toBe('blank');
  });
});
