import { Check, Ellipsis, type LucideIcon } from 'lucide-react';
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { buttonClass } from '@/ui/Button';

export interface SheetMenuItem {
  label: string;
  icon: LucideIcon;
  /** Destroys data: drawn in `danger`, and always behind a confirmation. */
  danger?: boolean;
  /** Opens a dialog, which the item advertises as a menu button does. */
  dialog?: boolean;
  /**
   * A setting the item turns on and off: announced as a checkbox
   * (`menuitemcheckbox`) that is checked or not, with a box drawn to match.
   * `onSelect` flips it. Left out, the item is a plain action.
   */
  checked?: boolean;
  /** Drawn below a separator line, which the arrow keys and letters pass over. */
  separatorBefore?: boolean;
  onSelect: () => void;
}

/** Whether `el` sits in a sticky or fixed box, which the page's scroll leaves in place. */
function ridesWithScreen(el: Element): boolean {
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    const { position } = getComputedStyle(at);
    if (position === 'sticky' || position === 'fixed') return true;
  }
  return false;
}

/**
 * The sheet header's overflow: what is done to the whole character now and
 * then (History, Export, Delete), kept off the header so Edit is the one
 * action there.
 *
 * A menu button (WAI-ARIA APG): Enter, Space or Down opens it on the first
 * item and Up on the last; Up and Down move round the items, Home and End jump
 * to the ends, and a letter jumps to the next item starting with it. Escape
 * closes it with focus back on the button, Tab closes it and moves on, and so
 * does a press anywhere outside it. Picking an item puts focus back on the
 * button before the item runs, so the dialog an item opens hands focus back
 * there too (`dialogs.tsx` keeps whatever had focus when it opened). A
 * checkbox item is picked the same way: it flips its setting and closes.
 */
export function SheetMenu({
  label,
  items,
  buttonRef,
}: {
  /** The button's accessible name; it has only an icon to show. */
  label: string;
  items: readonly SheetMenuItem[];
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  // Which item has focus while open; null while closed.
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const item = active === null ? null : itemRefs.current[active];
    // Where the header sticks the menu rides with it, so scrolling the page
    // never brings an item into view: it only moved the page under it. Where
    // the header scrolls away (a short screen), focus scrolls to the item.
    if (item) item.focus({ preventScroll: ridesWithScreen(item) });
  }, [active]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node && root.current?.contains(event.target))) setActive(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const close = () => {
    setActive(null);
    buttonRef.current?.focus();
  };

  const onButtonKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(event.key === 'ArrowDown' ? 0 : items.length - 1);
    }
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent) => {
    if (active === null) return;
    const last = items.length - 1;
    const move = (to: number) => {
      event.preventDefault();
      setActive(to);
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(active === last ? 0 : active + 1);
      case 'ArrowUp':
        return move(active === 0 ? last : active - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Escape':
        event.preventDefault();
        return close();
      case 'Tab':
        // Focus carries on to the next control on the page, as the key says.
        return setActive(null);
      default: {
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        const letter = event.key.toLowerCase();
        for (let step = 1; step <= items.length; step++) {
          const at = (active + step) % items.length;
          if (items[at]?.label.toLowerCase().startsWith(letter)) return move(at);
        }
      }
    }
  };

  return (
    <div ref={root} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        id={`${id}-button`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => (open ? close() : setActive(0))}
        onKeyDown={onButtonKeyDown}
        className={`${buttonClass({ variant: 'ghost', size: 'icon' })}${open ? ' bg-surface-raised text-ink' : ''}`}
      >
        <Ellipsis size={20} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={`${id}-menu`}
          role="menu"
          aria-labelledby={`${id}-button`}
          onKeyDown={onMenuKeyDown}
          className="absolute top-full right-0 z-30 mt-1 flex min-w-48 flex-col rounded-card bg-surface p-1 shadow-overlay ring ring-line"
        >
          {items.map((item, i) => {
            const Icon = item.icon;
            const shared = {
              ref: (el: HTMLButtonElement | null) => {
                itemRefs.current[i] = el;
              },
              tabIndex: -1,
              onFocus: () => setActive(i),
              onClick: () => {
                close();
                item.onSelect();
              },
              className: `flex min-h-tap items-center gap-3 rounded-control px-3 text-left text-body-strong hover:bg-surface-raised ${item.danger ? 'text-danger' : 'text-ink'}`,
            };
            const name = (
              <>
                <Icon size={18} aria-hidden="true" className="shrink-0" />
                {item.label}
              </>
            );
            return (
              <Fragment key={item.label}>
                {item.separatorBefore && <hr className="my-1 border-line" />}
                {item.checked === undefined ? (
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup={item.dialog ? 'dialog' : undefined}
                    {...shared}
                  >
                    {name}
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={item.checked}
                    {...shared}
                  >
                    {name}
                    <span
                      aria-hidden="true"
                      className={`ml-auto flex size-5 shrink-0 items-center justify-center rounded-control ${
                        item.checked ? 'bg-brand text-on-brand' : 'ring ring-line-strong ring-inset'
                      }`}
                    >
                      {item.checked && <Check size={14} strokeWidth={3} />}
                    </span>
                  </button>
                )}
              </Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
