import type { ReactNode } from 'react';
import type { PlayState, SpellcastingBlock } from '@/engine/types';
import type { DocUpdater } from '@/stores/characterSession';
import { Pips } from '@/ui/Pips';
import { ordinal, setArcanumUsed } from './castResources';

/**
 * How many pips sit beside their level in one cell of Play's grid. A track is
 * at least 9.5rem: the cell's left padding and the gap take 1.125rem, three
 * 2rem pips 6rem, and the level's count ("3 of 3") at most 2.3rem in the
 * built-in themes' fonts (Inter 2.28rem, Atkinson Hyperlegible Next 2.17rem,
 * Literata 2.06rem). A wider font, such as OpenDyslexic from the theme editor,
 * drops the pips below the name instead. A level with more takes a full row (a
 * 1st level of four, or a homebrew table's five), and its pips wrap there.
 */
const CELL_PIPS = 3;

/** A level's slots left, as its cell counts them. */
export const levelSlotsLeft = (block: SpellcastingBlock, play: PlayState, lvlIdx: number) =>
  (block.slots[lvlIdx] ?? 0) - (play.slotsSpent[lvlIdx] ?? 0);

/** A pact class's slots left, as its cell counts them. */
export const pactSlotsLeft = (pact: { count: number }, play: PlayState) =>
  pact.count - play.pactSlotsSpent;

/**
 * Every slot left in Play's grid, as its cells count them: the leveled pool
 * (every class's, drawn once) and each pact class's. Mystic Arcanum is not a
 * slot. `total` is how many the grid holds, 0 for a caster with none.
 */
export function slotsLeft(
  blocks: readonly SpellcastingBlock[],
  play: PlayState,
): { left: number; total: number } {
  let left = 0;
  let total = 0;
  const pool = blocks.find((b) => b.slots.some((n) => n > 0));
  pool?.slots.forEach((count, lvlIdx) => {
    if (count <= 0) return;
    total += count;
    left += Math.max(0, levelSlotsLeft(pool, play, lvlIdx));
  });
  for (const b of blocks) {
    if (b.pactSlots === undefined) continue;
    total += b.pactSlots.count;
    left += Math.max(0, pactSlotsLeft(b.pactSlots, play));
  }
  return { left, total };
}

/**
 * One track per 9.5rem of the card, as many as fit, and never wider than the
 * card: at 200% text on a phone 9.5rem is more than the card holds, and the
 * frame would clip the pips past its edge. The frame clips, so a pip's focus
 * ring is drawn inside its 32 by 44 box (`--tap-inset`, app.css) rather than
 * 2px outside it, where the frame cut the top of the first row's ring.
 */
const GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] overflow-hidden rounded-card ring ring-line ring-inset [&_button]:[--tap-inset:4px]';

/**
 * A cell's hairline is on its own foot, so a row of cells reads as one line.
 * No right padding: a pip's box already holds 7px each side of its dot.
 */
const CELL =
  'flex min-h-11 min-w-0 flex-wrap items-center gap-x-1.5 pl-3 shadow-[inset_0_-1px_0_var(--cg-line)]';

/**
 * A cell of Play's grid: its name over its count, then its pips. At 200% text
 * on a phone the pips drop below the name, and wrap there if they must.
 */
function Cell({
  name,
  count,
  wide,
  children,
}: {
  name: ReactNode;
  count?: ReactNode;
  wide: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`${CELL}${wide ? ' col-span-full' : ''}`}>
      {/* The name keeps its line unless the cell is narrower; the count never wraps. */}
      <span className="flex min-w-8 max-w-full flex-none flex-col text-label text-ink-muted">
        {name}
        {count !== undefined && (
          <span className="whitespace-nowrap font-normal text-caption tabular-nums">{count}</span>
        )}
      </span>
      {/* Beside the name when they all fit, else on a line of their own below it,
          wrapping there when even the cell's width is too narrow. */}
      <span className="flex flex-wrap items-center">{children}</span>
    </div>
  );
}

/**
 * A casting class's pips: its pact slots, its Mystic Arcanum and its spell
 * slots, each in `arcane` with the count in words beside it. A tap spends or
 * regains one by hand, as casting does by itself.
 *
 * `showSlots` is for the leveled pool, which is character-wide: only the first
 * class with slots draws it.
 *
 * Two layouts. `framed` is the Spells tab's: a hairline list inside the class's
 * card, one row per level. Without it, Play's: the levels side by side in a
 * grid as the card's width allows (one at 320px or at 200% text on a phone,
 * two on most phones and on a desktop's card, five across an iPad), each
 * its ordinal over its count beside the same pips; pact slots, the arcana and
 * the shared-slots caption keep full rows above them. Play's one spell card
 * draws every class's in one grid: `others` adds their pact slots and arcana.
 */
export function SpellSlots({
  block,
  others = [],
  play,
  update,
  showSlots,
  shared,
  framed = false,
}: {
  block: SpellcastingBlock;
  /** Play only: the other casting classes, whose pact slots and arcana join the grid. */
  others?: readonly SpellcastingBlock[];
  play: PlayState;
  update: DocUpdater;
  showSlots: boolean;
  /** Says the slots below are every casting class's, not just this one's. */
  shared: boolean;
  framed?: boolean;
}) {
  const arcana = block.mysticArcanum ?? [];
  const slots = showSlots && block.slots.some((n) => n > 0);
  const grid = framed ? [block] : [block, ...others];
  if (
    grid.every((b) => b.pactSlots === undefined && (b.mysticArcanum ?? []).length === 0) &&
    !slots
  ) {
    return null;
  }

  const pact = block.pactSlots;
  const pipsOf = (pact: { count: number }) => (
    <Pips
      total={pact.count}
      spent={play.pactSlotsSpent}
      onChange={(next) =>
        update((d) => {
          d.play.pactSlotsSpent = next;
        })
      }
      label={(slot) => `Pact slot ${slot}`}
      tone="arcane"
    />
  );
  const leftOf = (pact: { count: number }) => `${pactSlotsLeft(pact, play)} of ${pact.count}`;
  const pactPips = pact !== undefined && pipsOf(pact);
  const pactLeft = pact !== undefined && leftOf(pact);
  // One use per arcanum level, back on a long rest; a tap marks one used or
  // regained by hand, as a slot's pip does.
  const arcanumPips = (level: number) => (
    <Pips
      total={1}
      spent={play.arcanumUsed?.includes(level) === true ? 1 : 0}
      onChange={(next) =>
        update((d) => {
          setArcanumUsed(d.play, level, next > 0);
        })
      }
      label={() => `Level ${level} arcanum`}
      tone="arcane"
    />
  );
  const slotPips = (level: number, count: number) => (
    <Pips
      total={count}
      spent={play.slotsSpent[level - 1] ?? 0}
      onChange={(next) =>
        update((d) => {
          d.play.slotsSpent[level - 1] = next;
        })
      }
      label={(slot) => `Level ${level} slot ${slot}`}
      tone="arcane"
    />
  );
  const levels = block.slots.flatMap((count, lvlIdx) =>
    count > 0
      ? [
          {
            level: lvlIdx + 1,
            count,
            left: `${levelSlotsLeft(block, play, lvlIdx)} of ${count}`,
          },
        ]
      : [],
  );
  const sharedCaption = 'Slots (shared across classes)';

  if (!framed) {
    return (
      <div className={GRID}>
        {grid.map((b) =>
          b.pactSlots === undefined ? null : (
            <Cell
              key={`pact-${b.classUid}`}
              name={`Pact (level ${b.pactSlots.level})`}
              count={leftOf(b.pactSlots)}
              wide
            >
              {pipsOf(b.pactSlots)}
            </Cell>
          ),
        )}
        {grid.map((b) =>
          (b.mysticArcanum ?? []).length === 0 ? null : (
            <Cell key={`arcana-${b.classUid}`} name="Mystic Arcanum" wide>
              {(b.mysticArcanum ?? []).map((level) => (
                <span key={`arcanum-${String(level)}`} className="flex items-center">
                  <span className="text-label text-ink-muted">{ordinal(level)}</span>
                  {arcanumPips(level)}
                </span>
              ))}
            </Cell>
          ),
        )}
        {slots && shared && (
          <span className="col-span-full py-1 pl-3 text-caption text-ink-muted shadow-[inset_0_-1px_0_var(--cg-line)]">
            {sharedCaption}
          </span>
        )}
        {slots &&
          levels.map(({ level, count, left }) => (
            <Cell
              key={`slots-${String(level)}`}
              name={ordinal(level)}
              count={left}
              wide={count > CELL_PIPS}
            >
              {slotPips(level, count)}
            </Cell>
          ))}
      </div>
    );
  }

  const row = 'flex flex-wrap items-center pr-2 pl-4';
  const countEnd = (text: ReactNode) => (
    <span className="ml-auto pl-2 text-caption text-ink-muted tabular-nums">{text}</span>
  );
  return (
    <div className="flex flex-col divide-y divide-line overflow-hidden rounded-card ring ring-line ring-inset">
      {pact !== undefined && (
        <div className={row}>
          <span className="mr-1.5 text-label text-ink-muted">Pact (level {pact.level})</span>
          {pactPips}
          {countEnd(pactLeft)}
        </div>
      )}
      {arcana.length > 0 && (
        <div className={row}>
          <span className="mr-1.5 text-label text-ink-muted">Mystic Arcanum</span>
          {arcana.map((level) => (
            <span key={`arcanum-${String(level)}`} className="flex items-center">
              <span className="text-label text-ink-muted">Level {level}</span>
              {arcanumPips(level)}
            </span>
          ))}
        </div>
      )}
      {slots && (
        <div className="flex flex-col divide-y divide-line">
          {shared && (
            <span className="py-1 pr-2 pl-4 text-caption text-ink-muted">{sharedCaption}</span>
          )}
          {levels.map(({ level, count, left }) => (
            <div key={`slots-${String(level)}`} className={row}>
              <span className="w-14 shrink-0 text-label text-ink-muted">Level {level}</span>
              {slotPips(level, count)}
              {countEnd(left)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
