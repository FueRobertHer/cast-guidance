import type { CSSProperties } from 'react';
import { useStickyHeight } from '@/lib/useStickyHeight';

/**
 * The page's top scroll padding is the sticky header's height and the bar's
 * under it (A11Y-003). Inside the bar, `--sheet-bars-h` is the bar's own
 * height instead: how far app.css shifts the box a scroll to one of its
 * controls aims at, to clear the padding from the bar's top down.
 */
const SHIFT = { '--sheet-bars-h': 'var(--sheet-bar-h)' } as CSSProperties;

/**
 * Props for a bar that sticks under the sheet header (Build's change bar,
 * Items' Undo bar): it publishes its height as `--sheet-bar-h`, which the
 * page's top scroll padding counts, and marks itself so that, while it
 * sticks, a focus on one of its own controls does not count it as hidden
 * behind the bars and scroll the page (app.css, which notes where it still
 * does).
 */
export function useSheetBar() {
  return { ref: useStickyHeight('--sheet-bar-h'), 'data-sheet-bar': '', style: SHIFT };
}
