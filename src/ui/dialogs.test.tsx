// @vitest-environment jsdom
// A11Y-001: the dialog sheets open without a trigger, so nothing put focus back
// when one closed: a keyboard or screen-reader user answering "Delete?" was
// dropped at the top of the page. The prompt's input had no name either.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { askChoice, askConfirm, askText, DialogHost, loadDialogFrame } from './dialogs';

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

// The sheet's code loads apart from the entry chunk (ARCH-16), as the app
// loads it once the page is up: from then on an ask is drawn at once. Loaded
// here so a cold first load on a busy runner cannot eat the 1 s findBy wait.
beforeAll(async () => {
  await loadDialogFrame();
});

afterEach(cleanup);

/** Tab to a button and press it, as a keyboard user would: focus moves first. */
async function press(name: string) {
  const button = await screen.findByRole('button', { name });
  button.focus();
  fireEvent.click(button);
}

function renderWithOpener() {
  render(
    <>
      <button type="button">Opener</button>
      <DialogHost />
    </>,
  );
  const opener = screen.getByRole('button', { name: 'Opener' });
  opener.focus();
  return opener;
}

describe('DialogHost', () => {
  it('puts focus back where it was when a dialog closes', async () => {
    const opener = renderWithOpener();
    let answer: Promise<boolean> = Promise.resolve(true);
    act(() => {
      answer = askConfirm({ title: 'Delete it?' });
    });
    await press('Cancel');

    await expect(answer).resolves.toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('keeps the first opener across a dialog that opens as another closes', async () => {
    const opener = renderWithOpener();
    act(() => {
      void askConfirm({ title: 'First?' }).then(() => askConfirm({ title: 'Second?' }));
    });
    await press('Confirm');
    await press('Cancel');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('keeps the first opener when the next dialog opens before the first unmounts', async () => {
    // In a browser the answer's continuation runs before React commits the
    // close, so the second dialog opens while the first one's Confirm still
    // has focus. Clicking inside an async act reproduces that order.
    const opener = renderWithOpener();
    act(() => {
      void askConfirm({ title: 'First?' }).then(() => askConfirm({ title: 'Second?' }));
    });
    const confirm = await screen.findByRole('button', { name: 'Confirm' });
    confirm.focus();
    await act(async () => {
      fireEvent.click(confirm);
    });
    await press('Cancel');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('moves focus into the dialog when it opens', async () => {
    renderWithOpener();
    act(() => {
      void askConfirm({ title: 'Delete it?' });
    });
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    await press('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('names the prompt input after the question', async () => {
    const opener = renderWithOpener();
    let answer: Promise<string | null> = Promise.resolve('x');
    act(() => {
      answer = askText({ title: 'Rename hero', placeholder: 'Name' });
    });
    expect(await screen.findByRole('textbox', { name: 'Rename hero' })).toBeTruthy();
    // A text ask has a Close too (review item 6): no answer, focus back home.
    await press('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await expect(answer).resolves.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

// Review item 6: on a desktop the New character sheet (an askChoice) had no
// way out on screen, only Escape and the scrim.
describe('a visible Close', () => {
  it('closes a choice as no answer, and is last in the tab order', async () => {
    const opener = renderWithOpener();
    let answer: Promise<string | null> = Promise.resolve('x');
    act(() => {
      answer = askChoice({
        title: 'New character',
        options: [
          { id: 'wizard', label: 'Guided wizard' },
          { id: 'blank', label: 'Blank sheet' },
        ],
      });
    });
    const close = await screen.findByRole('button', { name: 'Close' });
    const buttons = screen.getAllByRole('button');
    // Focus still opens on the first option, not on Close.
    expect(buttons.at(-1)).toBe(close);
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement).not.toBe(close);
    expect(document.activeElement?.textContent).toContain('Guided wizard');
    await press('Close');
    await expect(answer).resolves.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('is not on a confirm, whose Cancel is the way out', async () => {
    renderWithOpener();
    act(() => {
      void askConfirm({ title: 'Delete it?' });
    });
    await screen.findByRole('button', { name: 'Cancel' });
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});
