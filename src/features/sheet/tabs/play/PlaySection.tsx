import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { type PlaySectionId, setSectionCollapsed, useCollapsedSections } from '@/lib/playPrefs';
import { announce } from '@/stores/announcer';
import { buttonClass } from '@/ui/Button';
import { PLAY_PART, playPartId } from './PlayQuickJump';

export type { PlaySectionId };

/**
 * Reorder mode as the Play tab hands it to its cards (DS PlaySection): the
 * cards drawn, in the order they are drawn, and the move that swaps one with
 * the card drawn next to it. Null while the mode is off. A context rather than
 * a prop, so the cards, which each render their own PlaySection, need not
 * pass it on.
 */
export interface PlayReorder {
  drawn: readonly PlaySectionId[];
  move: (id: PlaySectionId, by: -1 | 1) => void;
}

export const PlayReorderContext = createContext<PlayReorder | null>(null);

/**
 * A card on Play that folds from its heading (DS-001 PlaySection), so a long
 * sheet shows only what this fight needs. The heading is a button holding a
 * ChevronDown and the card's name; folded, the chevron turns to point right
 * and a one-line `summary` of what is left ends the heading. The whole row is
 * a 44px target, though a one-line heading is drawn 28px tall: the button's
 * 8px padding reaches past the row each way and its margins take it back, so
 * the row is never shorter than its words, however many lines they take. Two
 * folded headings in a column's 16px gap just meet.
 *
 * `aside` (Spellcasting's DC and attack badges) sits beside the heading,
 * folded or not. Nothing in the row shrinks narrower than its longest word:
 * short of room, the summary drops below the name and the aside below the
 * heading (8px below, where the button's reach ends), so no word is drawn
 * over another. The fold is kept per character on this device (`playPrefs`).
 * Folded, the body is `hidden`: out of sight, and out of reach of the
 * keyboard and screen readers. A card keeps its own state (a filter's
 * choice) above this, so it is still there when the card opens, or moves.
 *
 * A card with nothing in it is not drawn at all: that is the caller's check.
 *
 * In reorder mode (`PlayReorderContext`) the row ends, after the aside, with
 * the card's Move up and Move down (`MoveButtons`).
 *
 * Its `<section>` carries the DOM id `play-<id>` (`playPartId`), which the
 * jump strip finds it by and links to (PlayQuickJump).
 *
 * The heading row sticks under the sheet header while any of its card is in
 * view, and leaves with the card's foot (the section is its containing
 * block), so a long card can be folded from wherever it is read. The
 * button's 8px reach is the row's own padding, so the row's page colour
 * covers it as the card passes beneath; below, 1px short, so a card's 1px
 * outer edge (the contrast theme's shadow) is not drawn over. The row is
 * one layer up (`z-1`), and the body is a layer of its own (`isolate`), so a
 * chip's raised parts (chipFace.css, lift.css) stay under the row. That
 * keeps the row below the sheet's tab bar (`z-10`), which comes before the
 * page in the DOM: a row any higher is drawn over the bar as it scrolls past.
 * Two things plain sticky does not do are done here:
 *
 * - A fold from a stuck heading would leave it far above the screen, as the
 *   card's top is. The page moves by what the heading moved, so it stays
 *   under the finger, the next card just below it.
 * - Focus in the body clears the stuck row as well as the header
 *   (A11Y-003, WCAG 2.4.11): the row's measured height is the body's
 *   controls' top scroll margin (`--play-heading-h` on the section), and
 *   the page's scroll padding adds the header's.
 *
 * A heading too tall for the screen (`headingSticks`) stays in the flow.
 */
export function PlaySection({
  charId,
  id,
  title,
  summary,
  aside,
  children,
}: {
  charId: string;
  id: PlaySectionId;
  title: string;
  /** What is left, said in the heading while folded: "7 slots left", "2 attacks". */
  summary: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const folded = useCollapsedSections(charId).has(id);
  const reorder = useContext(PlayReorderContext);
  const bodyId = useId();
  const row = useStuckRow(folded);
  return (
    <section ref={row.section} id={playPartId(id)} className={`flex flex-col gap-2 ${PLAY_PART}`}>
      <div
        ref={row.row}
        data-play-heading=""
        className="sticky top-(--sheet-header-h,0px) z-1 -mt-2 -mb-[calc(0.5rem-1px)] flex flex-wrap items-center justify-between gap-x-2 gap-y-2 bg-bg px-1 pt-2 pb-[calc(0.5rem-1px)] data-unstuck:static"
      >
        <h2 className="grow text-heading">
          <button
            type="button"
            aria-expanded={!folded}
            aria-controls={bodyId}
            onClick={() => {
              row.keepInPlace();
              setSectionCollapsed(charId, id, !folded);
            }}
            className="-my-2 flex min-h-tap w-full flex-wrap items-center gap-x-2 py-2 text-left"
          >
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={`shrink-0 text-ink-muted transition-transform duration-200 ease-arrive ${
                folded ? '-rotate-90' : ''
              }`}
            />
            <span>{title}</span>
            {/* Only while folded, and after a space, so the button's name is
                "Attacks" open and "Attacks 2 attacks" folded. */}
            {folded && (
              <>
                {' '}
                <span className="ml-auto text-right font-normal text-caption text-ink-muted">
                  {summary}
                </span>
              </>
            )}
          </button>
        </h2>
        {aside}
        {reorder !== null && <MoveButtons id={id} title={title} reorder={reorder} />}
      </div>
      <div
        id={bodyId}
        hidden={folded}
        className="isolate flex flex-col gap-1.5 [&_*]:scroll-mt-(--play-heading-h,0px)"
      >
        {children}
      </div>
    </section>
  );
}

const HEADING_H = '--play-heading-h';

/**
 * Whether a heading row `row` px tall may stick: only while it takes no more
 * than a third of the screen below the sheet header (`headerFoot`, 0 where
 * the header scrolls away). With text at 200% on a 320 by 640 phone the header
 * is about 300px and Spellcasting's heading, its badges wrapped below its
 * name, 200px: stuck, they left about 80px of the card above the tab bar.
 * The other headings, 88px there, still stick.
 */
export function headingSticks(row: number, viewport: number, headerFoot: number): boolean {
  return row <= (viewport - headerFoot) / 3;
}

/**
 * The sticky heading row's helpers (see PlaySection). It measures the row,
 * and either lets it stick and publishes its height on the section for the
 * body's scroll margin, or, too tall for the screen (`headingSticks`), marks
 * it `data-unstuck`, which keeps it in the page's flow, with no margin.
 * Measured again as the row, the header or the window changes size.
 * `keepInPlace`, called just before a fold, scrolls the page by however far
 * the fold then moves the row on screen. A row not stuck does not move, so
 * the page stays put; a stuck one would jump to the card's top, far above.
 */
function useStuckRow(folded: boolean) {
  const [section, setSection] = useState<HTMLElement | null>(null);
  const [row, setRow] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (section === null || row === null) return;
    const header = document.querySelector<HTMLElement>('[data-sheet-header]');
    // Read from the header itself, as stickyColumn.ts does: it scrolls away
    // on a short screen.
    const headerFoot = () =>
      header !== null && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
    const measure = () => {
      const height = row.offsetHeight;
      const sticks = headingSticks(height, window.innerHeight, headerFoot());
      if (sticks) delete row.dataset.unstuck;
      else row.dataset.unstuck = '';
      section.style.setProperty(HEADING_H, `${sticks ? height : 0}px`);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(row);
    if (header !== null) observer?.observe(header);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      section.style.removeProperty(HEADING_H);
      delete row.dataset.unstuck;
    };
  }, [section, row]);
  // Where the row was on screen as the fold was asked for, until it is drawn.
  const before = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a fold is the trigger
  useLayoutEffect(() => {
    const top = before.current;
    before.current = null;
    if (top === null || row === null) return;
    const moved = row.getBoundingClientRect().top - top;
    if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' });
  }, [folded]);
  return {
    section: setSection,
    row: setRow,
    keepInPlace: () => {
      before.current = row?.getBoundingClientRect().top ?? null;
    },
  };
}

const MOVE = buttonClass({ variant: 'ghost', size: 'icon' });

/**
 * A card's Move up and Move down, in reorder mode: 44px icon buttons named for
 * the card ("Move Attacks up"). A move swaps the card with the one drawn above
 * or below it and says so. React then moves a card's section in the page,
 * which can take focus away, so focus goes back to the button pressed, or to
 * the other one once the card reaches that end. The button at an end stays
 * focusable (`aria-disabled`, not `disabled`), so focus always has a place.
 */
function MoveButtons({
  id,
  title,
  reorder,
}: {
  id: PlaySectionId;
  title: string;
  reorder: PlayReorder;
}) {
  const at = reorder.drawn.indexOf(id);
  const first = at <= 0;
  const last = at === -1 || at === reorder.drawn.length - 1;
  const up = useRef<HTMLButtonElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  // Which way the last move went, until focus is back on one of the buttons.
  const moved = useRef<-1 | 1 | null>(null);
  useLayoutEffect(() => {
    const by = moved.current;
    if (by === null) return;
    moved.current = null;
    const keep = by === -1 ? (first ? down : up) : last ? up : down;
    keep.current?.focus();
  });
  const press = (by: -1 | 1) => {
    if (by === -1 ? first : last) return;
    moved.current = by;
    reorder.move(id, by);
    announce(`Moved ${title} ${by === -1 ? 'up' : 'down'}`, {
      key: 'play-reorder-move',
      repeat: true,
    });
  };
  return (
    <div data-play-move="" className="ml-auto flex shrink-0 items-center">
      <button
        ref={up}
        type="button"
        aria-label={`Move ${title} up`}
        aria-disabled={first ? true : undefined}
        onClick={() => press(-1)}
        className={MOVE}
      >
        <ArrowUp size={18} aria-hidden="true" />
      </button>
      <button
        ref={down}
        type="button"
        aria-label={`Move ${title} down`}
        aria-disabled={last ? true : undefined}
        onClick={() => press(1)}
        className={MOVE}
      >
        <ArrowDown size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
