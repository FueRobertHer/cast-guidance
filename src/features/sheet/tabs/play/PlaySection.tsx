import { ChevronDown } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { setSectionCollapsed, useCollapsedSections } from '@/lib/playPrefs';
import { PLAY_PART, playPartId } from './PlayQuickJump';

/** The cards of Play's second column that fold, by the id their fold is kept under. */
export type PlaySectionId =
  | 'resources'
  | 'attacks'
  | 'actions'
  | 'combat-options'
  | 'spellcasting'
  | 'granted-spells';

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
 * choice) above this, so it is still there when the card opens.
 *
 * A card with nothing in it is not drawn at all: that is the caller's check.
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
      </div>
      <div id={bodyId} hidden={folded} className="flex flex-col gap-1.5">
        {children}
      </div>
    </section>
  );
}
