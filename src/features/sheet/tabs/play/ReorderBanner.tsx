import type { RefObject } from 'react';
import { reorderOpener, reorderSpeech, resetSectionOrder, setReorderMode } from '@/lib/playPrefs';
import { announce } from '@/stores/announcer';
import { Button } from '@/ui/Button';
import { cardClass } from '@/ui/surfaces';

/**
 * The card that tops Play's second column in reorder mode (DS PlaySection):
 * what the mode does, Reset order and Done. Not a part of the page the jump
 * strip lists: no `play-` id. The tab gives its heading focus as the mode
 * starts (`heading`), and scrolls it to 16px below the sticky header.
 *
 * Done turns the mode off and gives focus back to the control that turned it
 * on (the sheet menu's button), or to the sheet's title if that has gone.
 */
export function ReorderBanner({
  charId,
  count,
  heading,
}: {
  charId: string;
  /** How many cards are drawn, so how many there are to move. */
  count: number;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const done = () => {
    const back = reorderOpener();
    setReorderMode(false);
    announce(reorderSpeech(false), { key: 'play-reorder' });
    (back?.isConnected ? back : document.getElementById('sheet-title'))?.focus();
  };
  return (
    <div data-play-reorder="" className={`${cardClass} flex scroll-mt-4 flex-col gap-2`}>
      <h2 ref={heading} tabIndex={-1} className="text-heading focus:outline-none">
        Reorder cards
      </h2>
      <p className="text-caption text-ink-muted">
        {count >= 2
          ? 'Move a card up or down. Its place is kept for this character on this device.'
          : `With ${count === 1 ? 'only one card' : 'no cards'} here, there is nothing to reorder.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {count >= 2 && (
          <Button
            variant="outline"
            onClick={() => {
              resetSectionOrder(charId);
              announce('Cards back in their usual order', {
                key: 'play-reorder-reset',
                repeat: true,
              });
            }}
          >
            Reset order
          </Button>
        )}
        <Button variant="outline" onClick={done}>
          Done
        </Button>
      </div>
    </div>
  );
}
