import { ChevronsRight, Diamond, type LucideIcon, Triangle } from 'lucide-react';
import type { ActionEconomy } from '@/engine/types';

/**
 * The turn-economy marks (DS-001 Iconography): Lucide's Triangle for a bonus
 * action, Diamond for a reaction, ChevronsRight for something free (a rider on
 * a hit or on a spell). An action has none: most of what a character does is
 * one, so the marks pick out the rest. Outline only; a fill never means anything.
 */
const ICONS: Record<ActionEconomy, LucideIcon | undefined> = {
  action: undefined,
  bonus: Triangle,
  reaction: Diamond,
  none: ChevronsRight,
};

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
 * name the economy (This turn's Bonus action and Reaction, a filter chip).
 * Nothing for an action. In the colour of the text beside it.
 */
export function EconomyIcon({ economy, size = 14 }: { economy: ActionEconomy; size?: number }) {
  const Icon = ICONS[economy];
  return Icon === undefined ? null : <Icon size={size} aria-hidden="true" className="shrink-0" />;
}

/**
 * The mark that trails a row's name, at 14px in `ink-muted`, with its economy
 * as its accessible name and tooltip, since nothing else on the row may say
 * it. Nothing for an action.
 */
export function EconomyMark({ economy }: { economy: ActionEconomy }) {
  if (ICONS[economy] === undefined) return null;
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
