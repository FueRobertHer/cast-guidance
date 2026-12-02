import { AlertTriangle, ChevronsUp, Info, ShieldCheck } from 'lucide-react';
import type { DerivedSheet } from '@/engine/types';

/** A section's heading and the helper line under it (DS-001 `heading`, `caption`). */
export const H2 = 'px-1 text-heading';
export const HELP = 'px-1 text-caption text-ink-muted';
/** A quiet text link in a card's footer (temp HP, breakdown). */
export const LINK =
  'min-h-6 min-w-0 text-left text-caption font-semibold text-ink-muted underline decoration-line-strong underline-offset-3 hover:text-ink';
/** A name that opens its rules: dashed, so it reads as tappable without shouting. */
export const RULES = 'underline decoration-line-strong decoration-dashed';
/**
 * A list row of a name and its roll chips (attacks, spells). The name keeps at
 * least 4.5rem, and the chips (ROW_ACTIONS) drop under it as one group where
 * both do not fit (large text, several chips on a narrow phone), wrapping among
 * themselves past the row's width, rather than squeezing the name to a letter
 * or two and pushing the page sideways (A11Y-003). ROW_NAME is a spell's side:
 * its 1.5rem level and a gap, then the name.
 */
export const ROW = 'flex flex-wrap items-center gap-x-2 gap-y-1';
export const ROW_NAME = 'flex min-w-0 flex-1 basis-26 items-center gap-2';
/**
 * ROW_NAME beside its source's name in place of an ability's three letters (a
 * grant with no ability: an item's, a feat's): sized by its content, so the
 * chips drop under it first, and then the source's name under the spell's
 * (wrapping if it must), before it squeezes the spell's to a letter. Its name
 * button grows from its own width (not `flex-1`'s none), and the source's
 * name may shrink.
 */
export const ROW_NAME_WIDE = 'flex min-w-0 grow flex-wrap items-center gap-x-2 gap-y-0.5';
export const ROW_ACTIONS = 'ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end';
/**
 * A row's name: one line cut short while its list is at least 15rem wide, and
 * wrapped once narrower (large text), so none of it is lost where an ellipsis
 * would leave a few letters. The list is the query container.
 */
export const NAME = 'wrap-anywhere @min-[15rem]:truncate';
/**
 * A lasting state, on or off (Inspiration, Concentration): ToggleChip's look,
 * and its On and Off words, hidden from the buttons' names, which aria-pressed
 * already says. Each grows, so the pair stacks where both do not fit (a long
 * spell's name, large text) rather than push the page sideways (A11Y-003).
 */
export const TOGGLE =
  'flex min-h-tap min-w-0 grow items-center justify-center gap-2 rounded-control px-3 text-label transition-colors duration-120';
export const TOGGLE_OFF = 'text-ink-muted ring ring-line-strong ring-inset hover:text-ink';
/** The HP card's ±1: round `surface-raised` steppers, the icon in `danger` or `heal`. */
export const STEP =
  'flex h-12 w-12 items-center justify-center rounded-full bg-surface-raised transition-[background-color,scale] duration-120 hover:bg-surface-hover active:scale-92';
/** The HP bar's fill in each band (hpChange.ts): green, then amber, then red as it drops. */
export const BAND_FILL = { high: 'bg-heal', mid: 'bg-meter-mid', low: 'bg-danger' } as const;
/** Its ±5: a 36px tint of the same role inside a 44px target (A11Y-002). */
export const FIVE =
  'tap rounded-full text-label tabular-nums transition-[filter] duration-120 hover:brightness-112';
/** A card without its padding (surfaces' `cardClass`), for one whose rows pad themselves. */
export const FLUSH = 'cg-card rounded-card bg-surface shadow-card ring ring-line ring-inset';
/**
 * A cell of the Armor Class / Initiative / Speed / Proficiency strip (DS-001
 * StatStrip), and the small label under its number. Four across, two by two
 * where four would not fit: the strip is the query container.
 */
export const TILE = 'flex min-h-19 min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-2';
export const TILE_LABEL = 'wrap-anywhere text-[0.75rem] text-ink-muted leading-4';
/**
 * A cell a condition can wear or an effect can raise: its `ChipFace` lays it out
 * as `TILE` does the others. The strip does not clip, so that a raised cell's
 * mark can sit on its corner, and a cell on the card's corner rounds its own.
 */
export const WORN_TILE = 'relative flex min-h-19 min-w-0 flex-col';
/** A point pool's −5 / −1 / +1 / +5 (sorcery points, Lay on Hands). */
export const POOL_STEP =
  'tap rounded-pill bg-surface-raised px-2 text-label tabular-nums leading-none hover:bg-surface-hover unavailable:bg-surface-raised unavailable:text-ink-faint';

/** A cue line's look for an effect's own line (`DerivedSheet.cues`), by tone. */
export const CUE_TONE: Record<
  DerivedSheet['cues'][number]['tone'],
  { Icon: typeof Info; className: string }
> = {
  help: { Icon: ChevronsUp, className: 'text-heal' },
  ward: { Icon: ShieldCheck, className: 'text-ward' },
  warn: { Icon: AlertTriangle, className: 'text-guide' },
  info: { Icon: Info, className: 'text-ink-muted' },
};
