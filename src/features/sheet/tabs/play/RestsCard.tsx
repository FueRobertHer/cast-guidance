import { Hourglass, Moon } from 'lucide-react';
import { buttonClass } from '@/ui/Button';
import { PLAY_PART, playPartId } from './PlayQuickJump';

/**
 * The rest buttons, each opening its rest's sheet: what the rest gives back,
 * which effects in play it ends, and the table rules it follows. Its
 * `<section>` is the jump strip's Rests (`play-rests`).
 */
export function RestsCard({
  askRest,
  restId,
}: {
  /** Opens a rest's sheet, which hands focus back to `from` as it closes. */
  askRest: (rest: 'short' | 'long', from: HTMLElement) => void;
  restId: string;
}) {
  return (
    <section
      id={playPartId('rests')}
      aria-labelledby={`${restId}-h`}
      className={`flex min-w-0 flex-col gap-2 ${PLAY_PART}`}
    >
      <h2 id={`${restId}-h`} className="sr-only">
        Rests
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={(event) => askRest('short', event.currentTarget)}
          className={buttonClass({ variant: 'outline' })}
        >
          <Hourglass size={18} /> Short rest
        </button>
        <button
          type="button"
          onClick={(event) => askRest('long', event.currentTarget)}
          className={buttonClass({ variant: 'outline' })}
        >
          <Moon size={18} /> Long rest
        </button>
      </div>
    </section>
  );
}
