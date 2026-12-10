import type { ActionEconomy } from '@/engine/types';

/**
 * The turn-economy marks (DS-001 Iconography), drawn here on Lucide's 24-unit
 * grid so they sit beside Lucide's icons and take the theme's stroke as they
 * do (`economy-icon`, app.css): a flat-top hexagon for an action, a triangle
 * for a bonus action, a diamond for a reaction, two chevrons for something
 * free (a rider on a hit or on a spell).
 *
 * The hexagon is drawn flat-top rather than turned, with sharp corners, so its
 * top and foot are level edges rather than points. Its side corners stand 2.5 units in from
 * the box, one High Contrast stroke, so their miters (0.58 of a stroke past
 * the corner) never reach the edge. The triangle and the diamond are Lucide's
 * own outlines; so are the chevrons.
 *
 * Filled, a mark says the slot is there to spend (This turn's ready tiles, a
 * row that takes it); hollow, spent, or only a name for the economy (a filter
 * chip). The chevrons are never filled.
 */
const SHAPES: Record<ActionEconomy, { d: string; join?: 'miter'; plus?: string }> = {
  action: { d: 'M2.5 12 7.25 3.77h9.5L21.5 12l-4.75 8.23h-9.5Z', join: 'miter', plus: '12 12' },
  bonus: {
    d: 'M13.73 4a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z',
    // Low in the triangle, where it is wide, and clear of the base.
    plus: '12 14',
  },
  reaction: {
    d: 'M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41L13.7 2.71a2.41 2.41 0 0 0-3.41 0Z',
    plus: '12 12',
  },
  none: { d: 'm6 17 5-5-5-5m7 10 5-5-5-5' },
};

/** A plus 7 units across with 2-unit arms, centred on `at` ("x y"), as one closed outline. */
function plusOutline(at: string): string {
  const [x = 12, y = 12] = at.split(' ').map(Number);
  return `M${String(x - 1)} ${String(y - 3.5)}h2v2.5h2.5v2h-2.5v2.5h-2v-2.5h-2.5v-2h2.5Z`;
}

/** A plus 7 units across, as two strokes in the mark's own weight, centred on `at`. */
function plusStrokes(at: string): string {
  const [x = 12, y = 12] = at.split(' ').map(Number);
  return `M${String(x)} ${String(y - 3.5)}v7M${String(x - 3.5)} ${String(y)}h7`;
}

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
 * text beside it. `extra` marks one more of that slot from an effect (Haste's
 * action) with a plus: cut out of the filled mark, so whatever is behind the
 * tile shows through it, and drawn in the hollow one.
 */
export function EconomyIcon({
  economy,
  size = 14,
  filled = false,
  extra = false,
}: {
  economy: ActionEconomy;
  size?: number;
  filled?: boolean;
  extra?: boolean;
}) {
  const { d, join, plus } = SHAPES[economy];
  const fill = filled && economy !== 'none';
  const withPlus = extra && plus !== undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-economy={economy}
      className="economy-icon shrink-0"
    >
      {/* Filled with a plus, the outline keeps the stroke and a second
          shape, stroked by nothing, carries the fill with the plus cut out:
          a plus inside the stroked outline would be stroked too, which at
          High Contrast's 2.5 all but closes its arms. */}
      <path d={d} fill={fill && !withPlus ? 'currentColor' : 'none'} strokeLinejoin={join} />
      {withPlus &&
        (fill ? (
          <path
            d={`${d}${plusOutline(plus)}`}
            fill="currentColor"
            fillRule="evenodd"
            stroke="none"
          />
        ) : (
          <path d={plusStrokes(plus)} />
        ))}
    </svg>
  );
}

/**
 * The mark on a row (a spell's, an action's), at 14px and filled, with its
 * economy as its accessible name and tooltip, since nothing else on the row
 * may say it. `className` is its colour, `ink-muted` unless given: it replaces
 * that colour rather than adding to it, since of two `text-*` classes the
 * stylesheet's order would win, not the class list's.
 */
export function EconomyMark({
  economy,
  filled = true,
  className = 'text-ink-muted',
}: {
  economy: ActionEconomy;
  filled?: boolean;
  className?: string;
}) {
  const name = ECONOMY_NAMES[economy];
  return (
    <span
      role="img"
      aria-label={name}
      title={economy === 'none' ? `${name}: takes no action` : name}
      className={`inline-flex shrink-0 ${className}`}
    >
      <EconomyIcon economy={economy} filled={filled} />
    </span>
  );
}
