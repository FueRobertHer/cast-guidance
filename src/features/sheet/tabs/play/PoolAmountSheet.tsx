import { type ReactNode, useState } from 'react';
import { Button } from '@/ui/Button';
import { Sheet, SheetStandIn, useSheetOpenOnMount } from '@/ui/sheet';
import { TextField } from '@/ui/TextField';

interface PoolAmountSheetProps {
  /** The pool's name, the sheet's title. */
  label: string;
  /** What is left now: the field starts at it. */
  left: number;
  max: number;
  /** The pool's number, which opens the sheet. */
  trigger: ReactNode;
  /** Sets what is left, already a whole number from 0 to `max`. */
  onSet: (left: number) => void;
}

/**
 * What a typed amount leaves in a pool: a whole number, held to the pool's
 * size, so "70" in a pool of 60 fills it. Anything else is no amount.
 */
export function poolAmount(draft: string, max: number): number | undefined {
  const typed = draft.trim();
  if (!/^\d+$/.test(typed)) return undefined;
  return Math.min(max, Number(typed));
}

/**
 * A point pool's exact amount (Lay on Hands, sorcery points): its number
 * opens this, as the HP card's does, to type what is left rather than step to
 * it five at a time. The number alone until first pressed (`SheetStandIn`).
 */
export function PoolAmountSheet(props: PoolAmountSheetProps) {
  const [armed, setArmed] = useState(false);
  if (!armed) return <SheetStandIn trigger={props.trigger} onArm={() => setArmed(true)} />;
  return <PoolAmountContent {...props} />;
}

function PoolAmountContent({ label, left, max, trigger, onSet }: PoolAmountSheetProps) {
  // Mounted by the press that opens it; see `useSheetOpenOnMount`.
  const [open, setOpen] = useSheetOpenOnMount();
  const [draft, setDraft] = useState(String(left));
  const amount = poolAmount(draft, max);
  return (
    <Sheet.Root
      open={open}
      onOpenChange={(next) => {
        // Each opening starts from what is left now, not from the last draft.
        if (next) setDraft(String(left));
        setOpen(next);
      }}
    >
      <Sheet.Trigger asChild>{trigger}</Sheet.Trigger>
      <Sheet.Portal>
        <Sheet.Scrim />
        <Sheet.Panel aria-describedby={undefined} className="flex max-h-[85dvh] flex-col">
          <Sheet.Heading close>{label}</Sheet.Heading>
          <form
            className="flex min-h-0 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              if (amount === undefined) return;
              onSet(amount);
              setOpen(false);
            }}
          >
            {/* Large text on a short screen scrolls the field; Set stays in reach under it. */}
            <Sheet.Body>
              <TextField
                label="Left"
                help={`A whole number from 0 to ${max}`}
                inputMode="numeric"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                // Typing replaces the amount rather than adding to its end.
                onFocus={(event) => event.currentTarget.select()}
              />
            </Sheet.Body>
            <div className="shrink-0 pt-4">
              <Button type="submit" variant="brand" size="lg" block disabled={amount === undefined}>
                {amount === undefined ? 'Set' : `Set to ${amount} of ${max}`}
              </Button>
            </div>
          </form>
          {/* Set changes the pool: Close is the way out that changes nothing. */}
          <Sheet.CloseButton />
        </Sheet.Panel>
      </Sheet.Portal>
    </Sheet.Root>
  );
}
