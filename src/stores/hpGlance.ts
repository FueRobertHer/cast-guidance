import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/** Hit points as the Play tab's HP card shows them: its max is the one in force. */
export interface HpShown {
  current: number;
  max: number;
  temp: number;
}

export interface HpGlance {
  /** The HP card's numbers while the Play tab is open; null otherwise. */
  hp: HpShown | null;
  /** Whether no part of the HP card is in view under the sticky header. */
  offscreen: boolean;
  /** Opens the HP sheet as the card's number does, focus going back to `from` as it closes. */
  open: ((from: HTMLElement) => void) | null;
}

const NONE: HpGlance = { hp: null, offscreen: false, open: null };

/**
 * The HP card's numbers, for the HP button the sheet header shows while the
 * card is out of view (DS SheetHeader). The Play tab publishes them and clears
 * them as it goes; the header only reads. A store of its own, as the dice
 * tray's is, so the header (the layout's chunk, which every tab loads) needs
 * none of the Play tab's code to show them.
 */
export const hpGlanceStore = createStore<HpGlance>(() => NONE);

export function useHpGlance<T>(selector: (s: HpGlance) => T): T {
  return useStore(hpGlanceStore, selector);
}

/** Puts the store back as it is with no Play tab open. */
export function clearHpGlance(): void {
  hpGlanceStore.setState(NONE);
}

/** The sticky header's height, as the page's own rules resolve it (0 where it does not stick). */
function headerFoot(): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue('--sheet-header-h')
    .trim();
  return /^\d+(\.\d+)?px$/.test(value) ? value : '0px';
}

/**
 * Keeps `offscreen` up to date for the HP card `card`: true once no part of it
 * shows below the sticky header's foot. The header's height comes from
 * `--sheet-header-h`, which it publishes and which a short screen sets to 0 as
 * the header stops sticking (app.css); the watch is made again whenever that
 * changes. Without IntersectionObserver (jsdom, an old browser) it does
 * nothing, so the button never shows. Returns the function that stops it.
 */
export function watchHpCard(card: Element): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  let watch: IntersectionObserver | null = null;
  let foot = '';
  const remake = () => {
    const now = headerFoot();
    if (watch !== null && now === foot) return;
    foot = now;
    watch?.disconnect();
    watch = new IntersectionObserver(
      (entries) => {
        const last = entries.at(-1);
        if (last !== undefined) hpGlanceStore.setState({ offscreen: !last.isIntersecting });
      },
      { rootMargin: `-${foot} 0px 0px 0px` },
    );
    watch.observe(card);
  };
  remake();
  // The height is an inline style on <html>, set as the header resizes; the
  // short-screen rule changes what it resolves to as the window does.
  const style = new MutationObserver(remake);
  style.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  window.addEventListener('resize', remake);
  return () => {
    watch?.disconnect();
    style.disconnect();
    window.removeEventListener('resize', remake);
    hpGlanceStore.setState({ offscreen: false });
  };
}
