// @vitest-environment jsdom
// The banner stack keeps its height while a press is down, so a banner coming
// or going by itself cannot move a button out from under the finger. jsdom
// lays nothing out; e2e/specs/first-load.spec.ts has the press itself.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BannerStack, CLICK_GRACE_MS } from './BannerStack';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function stack(): HTMLElement {
  const { container } = render(
    <BannerStack>
      <p>Downloading</p>
    </BannerStack>,
  );
  const el = container.querySelector<HTMLElement>('[data-banner-stack]');
  if (el === null) throw new Error('no stack');
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 375, 40));
  return el;
}

const PRIMARY = { isPrimary: true, button: 0 };
/** Past any timer due in `ms`. */
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('BannerStack', () => {
  it('holds its height from the press to its click', () => {
    const el = stack();
    expect(el.style.height).toBe('');
    fireEvent.pointerDown(document.body, PRIMARY);
    expect(el.style.height).toBe('40px');
    // A banner coming in waits out of sight rather than cover the page.
    expect(el.style.overflowY).toBe('clip');
    fireEvent.pointerUp(document.body, PRIMARY);
    expect(el.style.height).toBe('40px');
    fireEvent.click(document.body);
    wait(0);
    expect(el.style.height).toBe('');
  });

  it('lets go after a press that made no click', () => {
    const el = stack();
    fireEvent.pointerDown(document.body, PRIMARY);
    fireEvent.pointerUp(document.body, PRIMARY);
    wait(CLICK_GRACE_MS - 1);
    expect(el.style.height).toBe('40px');
    wait(1);
    expect(el.style.height).toBe('');
  });

  it('keeps the first height for a press that follows at once', () => {
    const el = stack();
    fireEvent.pointerDown(document.body, PRIMARY);
    fireEvent.pointerUp(document.body, PRIMARY);
    wait(CLICK_GRACE_MS - 1);
    fireEvent.pointerDown(document.body, PRIMARY);
    wait(CLICK_GRACE_MS);
    expect(el.style.height).toBe('40px');
    fireEvent.click(document.body);
    wait(0);
    expect(el.style.height).toBe('');
  });

  it.each([
    ['a scroll takes the press', () => fireEvent.pointerCancel(document.body, PRIMARY)],
    ['a menu opens', () => fireEvent.contextMenu(document.body)],
    ['the window loses focus', () => fireEvent.blur(window)],
  ])('lets go when %s', (_when, end) => {
    const el = stack();
    fireEvent.pointerDown(document.body, PRIMARY);
    end();
    expect(el.style.height).toBe('');
  });

  it('lets go after a click its handler stops', () => {
    const el = stack();
    const button = document.body.appendChild(document.createElement('button'));
    button.addEventListener('click', (e) => e.stopPropagation());
    fireEvent.pointerDown(button, PRIMARY);
    fireEvent.click(button);
    wait(0);
    expect(el.style.height).toBe('');
    button.remove();
  });

  it('leaves a second finger and a right button alone', () => {
    const el = stack();
    fireEvent.pointerDown(document.body, { isPrimary: false, button: 0 });
    fireEvent.pointerDown(document.body, { isPrimary: true, button: 2 });
    expect(el.style.height).toBe('');
  });
});
