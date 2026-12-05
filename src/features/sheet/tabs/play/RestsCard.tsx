import { Hourglass, Moon } from 'lucide-react';
import { buttonClass } from '@/ui/Button';

/**
 * The rest buttons, each opening its rest's sheet: what the rest gives back,
 * which effects in play it ends, and the table rules it follows.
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
    <section aria-labelledby={`${restId}-h`} className="flex min-w-0 flex-col gap-2">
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
