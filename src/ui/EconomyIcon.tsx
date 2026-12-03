import { ChevronsRight, Diamond, Hexagon, type LucideIcon, Triangle } from 'lucide-react';
import type { ActionEconomy } from '@/engine/types';

/**
 * The turn-economy marks (DS-001 Iconography): Lucide's Hexagon on its side
 * (flat top) for an action, Triangle for a bonus action, Diamond for a
 * reaction, ChevronsRight for something free (a rider on a hit or on a spell).
 * Outline only; a fill never means anything.
 */
const ICONS: Record<ActionEconomy, LucideIcon> = {
  action: Hexagon,
  bonus: Triangle,
  reaction: Diamond,
  none: ChevronsRight,
};

/**
 * Lucide's Hexagon stands point up, the outline of the d20 (rolling) and of
 * the logo; turned a quarter it has a flat top, which only an action has.
 */
const TURNED: Partial<Record<ActionEconomy, string>> = { action: 'rotate-90' };

/** Each economy in words, as a mark's accessible name. */
export const ECONOMY_NAMES: Record<ActionEconomy, string> = {
  action: 'Action',
  bonus: 'Bonus action',
  reaction: 'Reaction',
  none: 'Free',
};

/** The economies in the order a list of them is read: the turn's three, then free. */
export const ECONOMY_ORDER: readonly ActionEconomy[] = ['action', 'bonus', 'reaction', 'none'];

/**
 * The bare mark, hidden from assistive tech: for a place whose words already
 * name the economy (This turn's tiles, a filter chip). In the colour of the
 * text beside it.
 */
export function EconomyIcon({ economy, size = 14 }: { economy: ActionEconomy; size?: number }) {
  const Icon = ICONS[economy];
  const turned = TURNED[economy];
  return (
    <Icon
      size={size}
      aria-hidden="true"
      className={turned === undefined ? 'shrink-0' : `shrink-0 ${turned}`}
    />
  );
}

/**
 * The mark that trails a row's name, at 14px in `ink-muted`, with its economy
 * as its accessible name and tooltip, since nothing else on the row may say it.
 */
export function EconomyMark({ economy }: { economy: ActionEconomy }) {
  const name = ECONOMY_NAMES[economy];
  return (
    <span
      role="img"
      aria-label={name}
      title={economy === 'none' ? `${name}: takes no action` : name}
      className="inline-flex shrink-0 text-ink-muted"
    >
      <EconomyIcon economy={economy} />
    </span>
  );
}
