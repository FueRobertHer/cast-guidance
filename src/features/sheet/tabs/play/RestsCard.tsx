import { Hourglass, Moon } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import type { TableRuleId } from '@/engine/castGuidance';
import { buttonClass } from '@/ui/Button';
import { askConfirm } from '@/ui/dialogs';
import type { InForce } from './inForce';
import { longRestDetail, NONE, RestRule } from './RestRule';
import type { RestActions } from './restActions';

/** The rest buttons, and the table rules that say how long each takes and what it heals. */
export function RestsCard({
  setRestAsked,
  setRuleOpen,
  restId,
  rules,
  inPlay,
  finishRest,
}: {
  setRestAsked: Dispatch<SetStateAction<{ rest: 'short' | 'long'; open: boolean }>>;
  setRuleOpen: Dispatch<SetStateAction<TableRuleId | null>>;
  restId: string;
} & Pick<InForce, 'rules' | 'inPlay'> &
  Pick<RestActions, 'finishRest'>) {
  return (
    <section
      aria-labelledby={`${restId}-h`}
      className="flex min-w-0 flex-col gap-2 lg:col-start-1 lg:row-start-2"
    >
      <h2 id={`${restId}-h`} className="sr-only">
        Rests
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          // Always a sheet: hit dice to spend, what comes back, and which
          // effects in play the rest ends.
          onClick={() => setRestAsked({ rest: 'short', open: true })}
          className={buttonClass({ variant: 'outline' })}
        >
          <Hourglass size={18} /> Short rest
        </button>
        <button
          type="button"
          onClick={async () => {
            if (inPlay.length > 0) {
              setRestAsked({ rest: 'long', open: true });
              return;
            }
            const ok = await askConfirm({
              title: 'Long rest',
              detail: longRestDetail(rules.hpOnLongRest),
              confirmLabel: 'Rest',
            });
            if (ok) finishRest('long', NONE);
          }}
          className={buttonClass({ variant: 'outline' })}
        >
          <Moon size={18} /> Long rest
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <RestRule id="restLength" value={rules.restLength} onOpen={setRuleOpen} />
        <RestRule id="hpOnLongRest" value={rules.hpOnLongRest} onOpen={setRuleOpen} />
      </div>
    </section>
  );
}
