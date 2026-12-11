import { useId } from 'react';

/**
 * The ritual mark (the Play tab mocks' "fading cylinder", Play D3): a column rising
 * from a ground circle, fading as it rises, drawn in the text colour. The
 * gradients' ids come from `useId`, so two marks on a page never share one.
 */
export function RitualIcon({ size = 16 }: { size?: number }) {
  // An id fit for `url(#...)`: React's ids carry punctuation.
  const id = `ritual${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.88" />
          <stop offset="55%" stopColor="currentColor" stopOpacity="0.32" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-edge`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
          <stop offset="75%" stopColor="currentColor" stopOpacity="0.35" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* The column, and its walls, fading upward. */}
      <path d="M3.2 12.6 V2.2 H12.8 V12.6 A4.8 1.9 0 0 1 3.2 12.6 Z" fill={`url(#${id}-fill)`} />
      <line
        x1="3.2"
        y1="12.6"
        x2="3.2"
        y2="2.2"
        stroke={`url(#${id}-edge)`}
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <line
        x1="12.8"
        y1="12.6"
        x2="12.8"
        y2="2.2"
        stroke={`url(#${id}-edge)`}
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      {/* The ground circle it rises from. */}
      <ellipse
        cx="8"
        cy="12.6"
        rx="4.8"
        ry="1.9"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.35"
      />
    </svg>
  );
}

/**
 * The mark that trails a spell row's name where it can be cast as a ritual, in
 * `arcane` at 16px, named "Ritual" for assistive tech and in its tooltip.
 * `only` is a spell cast only as a ritual (a wizard's unprepared spellbook
 * ritual): the mark says "Ritual only" after it, so it reads without a legend,
 * and is named "Ritual only". Short of room (320px with text at 200%), the
 * mark may shrink, so "only" wraps under "Ritual" rather than run past the row.
 */
export function RitualMark({ only = false }: { only?: boolean }) {
  return (
    <span
      role="img"
      aria-label={only ? 'Ritual only' : 'Ritual'}
      title={
        only
          ? 'Ritual only: not prepared, so cast as a ritual, with no slot and 10 minutes longer'
          : 'Ritual: can be cast with no slot, 10 minutes longer'
      }
      className="inline-flex items-center gap-0.5 text-arcane"
    >
      <RitualIcon />
      {only && <span className="text-caption text-ink-muted">Ritual only</span>}
    </span>
  );
}
