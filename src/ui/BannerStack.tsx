import { type ReactNode, useEffect, useRef } from 'react';

/**
 * How long after a press lifts its click may still come. A mouse's comes with
 * the release; a touch's is a tap the browser works out just after it.
 */
export const CLICK_GRACE_MS = 300;

/**
 * Keeps `el` the height it has when a press starts until the press is over,
 * its click included. Returns what stops it.
 */
function holdHeightWhilePressed(el: HTMLElement): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    clearTimeout(timer);
    el.style.removeProperty('height');
    el.style.removeProperty('overflow-y');
  };
  const releaseIn = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(release, ms);
  };
  const down = (e: PointerEvent) => {
    // Another finger or button belongs to no tap.
    if (!e.isPrimary || e.button !== 0) return;
    clearTimeout(timer);
    // A press soon after another keeps the height still held for that one.
    if (el.style.height !== '') return;
    el.style.height = `${el.getBoundingClientRect().height}px`;
    // Down only: from `lg` a banner's fill runs out past its sides.
    el.style.overflowY = 'clip';
  };
  const up = (e: PointerEvent) => {
    if (e.isPrimary) releaseIn(CLICK_GRACE_MS);
  };
  // Once what the click does has run.
  const click = () => releaseIn(0);
  // Captured, so a handler that stops the event cannot leave the height held.
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('click', click, true);
  window.addEventListener('pointercancel', release, true);
  // A menu can keep the release for itself (Control and a click on a Mac).
  window.addEventListener('contextmenu', release, true);
  window.addEventListener('blur', release);
  return () => {
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('click', click, true);
    window.removeEventListener('pointercancel', release, true);
    window.removeEventListener('contextmenu', release, true);
    window.removeEventListener('blur', release);
    release();
  };
}

/**
 * The shell's banners (DS-001), in the page above the screen, which they push
 * down. Many come and go by themselves (the game data download's leaves when
 * it is done), and one doing so under a press moved the button out from under
 * the finger: the release landed beside it and nothing happened. So while a
 * press is down the stack keeps its height, and the page moves after it.
 */
export function BannerStack({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current === null ? undefined : holdHeightWhilePressed(ref.current)), []);
  return (
    <div ref={ref} data-banner-stack="">
      {children}
    </div>
  );
}
