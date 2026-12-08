import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import { createContext, type ReactNode, useContext, useId, useLayoutEffect, useRef } from 'react';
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
  return (
    <section id={playPartId(id)} className={`flex flex-col gap-2 ${PLAY_PART}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 px-1">
        <h2 className="grow text-heading">
          <button
            type="button"
            aria-expanded={!folded}
            aria-controls={bodyId}
            onClick={() => setSectionCollapsed(charId, id, !folded)}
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
      <div id={bodyId} hidden={folded} className="flex flex-col gap-1.5">
        {children}
      </div>
    </section>
  );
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
