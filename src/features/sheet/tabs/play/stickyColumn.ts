import { type RefCallback, useLayoutEffect, useState } from 'react';

/** The column's measured height, which its sticky rule reads (app.css). */
const HEIGHT = '--play-column-h';
/** How far the column's own place sits below the top of its grid cell. */
const SHIFT = '--play-column-shift';
/**
 * The room left under the header (the page's `pt-1`, 0.25rem) and over the
 * screen's foot (its `lg:pb-4`, 1rem), in px for a root font of `rem` px.
 */
const topGap = (rem: number) => rem / 4;
const footGap = (rem: number) => rem;

/**
 * Whether a column `height` tall fits on screen under the header. One that
 * does sticks by its top and never moves; app.css's `min()` decides the same,
 * in rem, so a larger text size widens the gaps here too.
 */
export function columnFits(
  height: number,
  screen: number,
  headerFoot: number,
  rem: number,
): boolean {
  return height <= screen - headerFoot - topGap(rem) - footGap(rem);
}

/**
 * Where the column's own place goes in its cell (the spacer's height) when
 * the page turns round, so that it carries on from where it was: `from`, its
 * top before this scroll, moved with the page by `dy`. Never above the cell's
 * top, and never so low that the column would reach past the other column
 * (`room` tall), which would make the row, and the page, grow.
 */
export function columnShift({
  from,
  dy,
  cellTop,
  height,
  room,
}: {
  from: number;
  dy: number;
  cellTop: number;
  height: number;
  room: number;
}): number {
  return Math.max(0, Math.min(Math.floor(from - dy - cellTop), room - height));
}

export interface StickyColumn {
  /** The first column's grid cell, which holds the spacer. */
  cell: RefCallback<HTMLElement>;
  /** The column itself, sticky from `lg`. */
  column: RefCallback<HTMLElement>;
  /** The second column, which sets how tall the row is. */
  other: RefCallback<HTMLElement>;
}

/**
 * The Play tab's first column from `lg`, kept in sight as the page scrolls
 * either way (an owner decision, 2026-12-03). A column that fits under the
 * header sticks by its top. A taller one moves with the page until its foot
 * shows (scrolling down) or its top does (scrolling up), then stays.
 *
 * Plain sticky can only do one of those, and a column stuck by its foot does
 * not move as the page scrolls back up, so a control in its hidden top that
 * Shift+Tab or find-in-page scrolled to stayed out of sight. Here the column
 * stays CSS sticky, so the browser moves it as it scrolls, and this only
 * acts as the page turns round: it puts the column's own place (a spacer
 * above it) where the column is, moved with the page by that scroll, and
 * switches which edge sticks (app.css, `[data-scrolling]`). A jump to a
 * focused control is such a turn, so the column comes along with the page.
 *
 * A column that grows or stops fitting without a scroll (the death saves
 * appearing as HP reaches 0, a taller header) keeps its top where it was,
 * rather than rising to stick by its foot with the control just pressed.
 * Near the end of the page it cannot: its cell has no room below it there,
 * so its foot stays on screen and it rises by what it grew.
 *
 * Off (`enabled` false) below `lg`, where the tab is one column; on a short
 * screen the column is not sticky and this leaves it alone.
 */
export function useStickyColumn(enabled: boolean): StickyColumn {
  const [cell, setCell] = useState<HTMLElement | null>(null);
  const [column, setColumn] = useState<HTMLElement | null>(null);
  const [other, setOther] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!enabled || cell === null || column === null || other === null) return;
    const header = document.querySelector<HTMLElement>('[data-sheet-header]');
    let shift = 0;
    let up = false;
    let lastY = window.scrollY;
    let lastTop = column.getBoundingClientRect().top;
    const place = (nextShift: number, nextUp: boolean) => {
      shift = nextShift;
      up = nextUp;
      cell.style.setProperty(SHIFT, `${shift}px`);
      if (up) column.dataset.scrolling = 'up';
      else delete column.dataset.scrolling;
    };
    // Read from the header itself, not its published height, which its own
    // observer may not have updated yet when the header has just grown.
    const headerFoot = () =>
      header !== null && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
    const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const fits = () => columnFits(column.offsetHeight, window.innerHeight, headerFoot(), rem());
    const settled = () => getComputedStyle(column).position !== 'sticky' || fits();
    let fitted = settled();
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastY;
      lastY = y;
      const from = lastTop;
      lastTop = column.getBoundingClientRect().top;
      if (dy === 0 || dy < 0 === up) return;
      fitted = settled();
      if (fitted) {
        if (shift !== 0 || up) place(0, false);
        return;
      }
      place(
        columnShift({
          from,
          dy,
          cellTop: cell.getBoundingClientRect().top,
          height: column.offsetHeight,
          room: other.offsetHeight,
        }),
        dy < 0,
      );
      lastTop = column.getBoundingClientRect().top;
    };
    // A column whose content changed, a header that grew, or a window
    // resized: a column that now fits sticks by its top; one that grew, or
    // just stopped fitting, keeps its top (read before its new height reaches
    // its rule) by turning as if the page scrolled up, since stuck by its
    // foot it would rise by all it grew, taking the control just pressed
    // under the header; and the spacer never grows the row.
    let lastHeight = column.offsetHeight;
    const measure = () => {
      const top = column.getBoundingClientRect().top;
      const height = column.offsetHeight;
      const grew = height > lastHeight;
      lastHeight = height;
      column.style.setProperty(HEIGHT, `${height}px`);
      const wasFitted = fitted;
      fitted = settled();
      if (fitted) {
        if (shift !== 0 || up) place(0, false);
      } else if ((wasFitted || grew) && !up) {
        place(
          columnShift({
            // One that fitted sat at the header's foot; under a header that
            // just grew, that is now under the header.
            from: wasFitted ? Math.max(top, headerFoot() + topGap(rem())) : top,
            dy: 0,
            cellTop: cell.getBoundingClientRect().top,
            height: column.offsetHeight,
            room: other.offsetHeight,
          }),
          true,
        );
      } else if (shift > other.offsetHeight - column.offsetHeight) {
        place(Math.max(0, other.offsetHeight - column.offsetHeight), up);
      }
      lastTop = column.getBoundingClientRect().top;
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(column);
    observer?.observe(other);
    if (header !== null) observer?.observe(header);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      column.style.removeProperty(HEIGHT);
      cell.style.removeProperty(SHIFT);
      delete column.dataset.scrolling;
    };
  }, [enabled, cell, column, other]);
  return { cell: setCell, column: setColumn, other: setOther };
}
