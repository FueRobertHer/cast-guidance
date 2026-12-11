import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { RulesVersion } from '@/data5e/rulesVersion';
import { grantBadgeTitle, grantLimitWords, type SpellCast } from '@/features/sheet/castPlan';
import { SpellCastChips } from '@/features/sheet/SpellCastChips';
import { SpellInfoSheet } from '@/features/sheet/SpellInfoSheet';
import { ConcentrationMark } from '@/features/sheet/spellcastingMarks';
import { signed } from '@/lib/signed';
import { badgeClass } from '@/ui/Badge';
import type { ChipWear } from '@/ui/ChipFace';
import type { D20Ask } from '@/ui/d20Tests';
import { EconomyMark } from '@/ui/EconomyIcon';
import { NotInFreeRulesTag } from '@/ui/gameContent';
import { RitualMark } from '@/ui/RitualIcon';
import type { SpellRowAttack, SpellRowModel } from './spellRows';
import { NAME, ROW, ROW_ACTIONS, ROW_NAME, RULES } from './styles';

/**
 * Where a spell row stands, which sets its look: Play's spell card, Play's
 * innate and granted spells, or the Spells tab.
 */
type SpellRowSurface = 'play' | 'granted' | 'spells';

/** A row's Cast and dice: its cast, as its surface pays for it, and how it rolls the spell attack. */
interface SpellRowChips {
  cast: SpellCast;
  /** The spell attack chip's d20 test, as this surface asks it. */
  rollAttack: (attack: SpellRowAttack) => () => D20Ask;
  /** The conditions on the attack chips. */
  wear: ChipWear;
  /** On Cast and the dice chip that casts: only what stops casting. */
  castWear: ChipWear;
  castTitle: string;
  castName?: string | undefined;
  usedUp?: boolean;
  /** Whether a spell with no dice shows Cast (`SpellCastChips`); on by default. */
  castButton?: boolean;
}

/** The parts a surface adds to the row. */
interface SpellRowSlots {
  /** Marks of the surface's own, after the spell's and before the verbal warning. */
  marks?: ReactNode;
  /** The line under the name: a grant's origin and its pool's pips, or the Spells tab's facts. */
  under?: ReactNode;
  /** Before the chips: a Prepare toggle, a save DC. */
  leading?: ReactNode;
  /** After the chips: End, while it runs. */
  trailing?: ReactNode;
  /**
   * A granted row's line of its own across the row, under the name and the
   * chips: its pool's stepper, which needs the row's width.
   */
  below?: ReactNode;
}

/**
 * One spell row (DS-001 SpellRow), on Play's spell card, Play's innate and
 * granted spells and the Spells tab: its name, which opens its rules in
 * place, then its marks, and its Cast and dice at the end, dropping under the
 * name as one group where both do not fit (large text, several chips on a
 * narrow phone) rather than squeeze the name or push the page sideways
 * (A11Y-003). The marks follow the name in the order a player scans for them
 * mid-fight: a casting time longer than a turn in words, the Brain for
 * concentration, the ritual mark (with "Ritual only" where it is cast only as
 * a ritual), the surface's own, and the warning that a character who cannot
 * speak cannot give its verbal component. While concentrating on it the row
 * tints `arcane-soft` and its Brain fills.
 *
 * On Play, the turn-economy mark stands in a rail before the name (plan PR
 * 15), in one column down the card, so bonus actions and reactions are found
 * at a glance: ink for those, ink-muted for an action, and empty for a cast
 * longer than a turn, a spell cast only as a ritual, or one whose casting time
 * is unknown. A fixed 16px, as the 14px mark is: in rem it doubled at 200%
 * text and took the name's room. The Spells tab has no rail: its casting time
 * is in the line of facts under the name, and a spell cast only as a ritual
 * there carries a Ritual badge (its `marks`).
 *
 * With no model (its file has not arrived) the row is its name alone. A spell
 * the free rules leave out keeps the name it was saved under, with a tag
 * saying so (`outsideFreeRules`).
 */
export function SpellRowLine({
  surface,
  rowKey,
  name,
  source,
  version,
  subtitle,
  rulesFooter,
  model,
  muted = false,
  outsideFreeRules = false,
  chips,
  slots = {},
}: {
  surface: SpellRowSurface;
  /** Marks the row, for focus to find it once it moves (`data-spell-row`, `data-grant-row`). */
  rowKey?: string | undefined;
  name: string;
  source: string;
  version: RulesVersion;
  /** Under the title of the rules sheet: where the spell comes from. */
  subtitle: string;
  /** Under the spell's rules when its name is tapped (see `SpellInfoSheet`). */
  rulesFooter?: ReactNode;
  model?: SpellRowModel;
  /** The name quieter: cast only as a ritual on Play, not prepared on Spells. */
  muted?: boolean;
  /** Its entry is one the free rules leave out (`spellShelved`): the row says so. */
  outsideFreeRules?: boolean;
  chips?: SpellRowChips | undefined;
  slots?: SpellRowSlots;
}) {
  const { marks, under, leading, trailing, below } = slots;
  const running = model?.running === true;
  const play = surface !== 'spells';

  const trigger = (
    <SpellInfoSheet
      name={name}
      source={source}
      version={version}
      subtitle={subtitle}
      footer={rulesFooter}
      trigger={
        <button type="button" className={NAME_BUTTON[surface](muted)}>
          {name}
        </button>
      }
    />
  );
  const title = (
    <div className={TITLE_LINE[surface]}>
      {trigger}
      {play && model?.longTime !== undefined && (
        <span className="shrink-0 text-caption text-ink-muted">{model.longTime}</span>
      )}
      {model?.concentration === true && <ConcentrationMark on={running} />}
      {/* Only where its Cast offers a ritual. */}
      {play && model?.ritual !== undefined && <RitualMark only={model.ritual === 'only'} />}
      {marks}
      {outsideFreeRules && <NotInFreeRulesTag />}
      {model?.verbalBlock !== undefined && (
        <span className="shrink-0 text-guide" title={model.verbalBlock}>
          <AlertTriangle size={14} />
          <span className="sr-only">{model.verbalBlock}</span>
        </span>
      )}
    </div>
  );
  const attack = model?.attack;
  const actions = (
    <>
      {leading}
      {chips !== undefined && (
        <SpellCastChips
          cast={chips.cast}
          running={running}
          runningLevel={chips.cast.doc.play.concentratingOn?.level}
          usedUp={chips.usedUp}
          castButton={chips.castButton}
          attack={
            attack === undefined
              ? undefined
              : {
                  expr: attack.expr,
                  // "Atk +7" on Play; the Spells tab's chip shows the modifier alone.
                  display: play ? `Atk ${signed(attack.modifier)}` : signed(attack.modifier),
                  roller: chips.rollAttack(attack),
                }
          }
          wear={chips.wear}
          castWear={chips.castWear}
          castTitle={chips.castTitle}
          castName={chips.castName}
        />
      )}
      {trailing}
    </>
  );
  const rail = (className: string) => (
    <span data-mark-rail="" className={className}>
      {model?.rail !== undefined && (
        <EconomyMark
          economy={model.rail}
          className={model.rail === 'action' ? 'text-ink-muted' : 'text-ink'}
        />
      )}
    </span>
  );

  if (surface === 'play') {
    const level = model?.level;
    return (
      <div
        data-spell-row={rowKey}
        className={`min-h-10 ${ROW} ${running ? '-mx-2 rounded-tick bg-arcane-soft px-2' : ''}`}
      >
        <div className={ROW_NAME}>
          {/* The level and the mark rail as one, with no gap between: the
              level's words never fill its column, which leaves the space.
              Outside the wrapping marks, so the rail never drops below the
              name. */}
          <span className="flex shrink-0 items-center">
            <span className="w-6 shrink-0 text-caption text-ink-muted">
              {level === undefined ? (
                <span title="Level unknown: this spell isn't in the downloaded data">
                  ?<span className="sr-only"> level unknown</span>
                </span>
              ) : level === 0 ? (
                'c'
              ) : (
                `L${level}`
              )}
            </span>
            {rail('flex w-[16px] shrink-0 justify-center')}
          </span>
          {title}
        </div>
        <span className={`${ROW_ACTIONS} gap-1`}>{actions}</span>
      </div>
    );
  }

  if (surface === 'granted') {
    return (
      <div
        data-grant-row={rowKey}
        className={`min-h-11 ${ROW} border-line border-b py-1.5 last:border-b-0`}
      >
        {/* The rail and the name's column hold together, so the rail never
            drops above the name where the row wraps; the name keeps its
            10rem beside the rail's fixed 16px and the gap. The rail is level
            with the name's first line rather than centred on the row, since
            the line under the name is part of the row here, and at the row's
            edge, since the card has no level column. */}
        <div className="flex min-w-0 flex-1 basis-[calc(10.5rem_+_16px)] items-start gap-2">
          {rail('flex h-6 w-[16px] shrink-0 items-center justify-center')}
          <div className="flex min-w-0 flex-1 flex-col">
            {title}
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-ink-muted">
              {under}
            </div>
          </div>
        </div>
        <span className={`${ROW_ACTIONS} gap-1`}>{actions}</span>
        {below !== undefined && <div className="min-w-0 basis-full">{below}</div>}
      </div>
    );
  }

  return (
    <div
      data-spell-row={rowKey}
      className={`flex min-h-15 flex-wrap items-center gap-x-2 gap-y-1 py-2 pr-3 pl-4 ${
        running ? 'bg-arcane-soft' : ''
      }`}
    >
      <div className="min-w-0 flex-1 basis-26">
        {title}
        {under !== undefined && <div className="text-caption text-ink-muted">{under}</div>}
      </div>
      {model !== undefined && (
        <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5">
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * What is left of a grant's uses where its row does not spend them itself (an
 * item's charges, a feature's pool, which Resources holds): "1/1 per day".
 * Uses left of an innate spell are magic's to spend, so `arcane`; spent, a
 * neutral badge.
 */
export function GrantUsesBadge({
  usage,
  origin,
  remaining,
  max,
}: {
  usage: string | undefined;
  origin: string;
  remaining: number;
  max: number;
}) {
  const depleted = remaining <= 0;
  return (
    <span
      title={grantBadgeTitle(usage, origin, depleted)}
      className={`shrink-0 ${badgeClass(depleted ? 'neutral' : 'arcane')}`}
    >
      {remaining}/{max} {grantLimitWords(usage)}
    </span>
  );
}

/**
 * The name's look on each surface: on Play's spell card one line cut short
 * where the list is wide (`NAME`); on its granted spells wrapped rather than
 * cut, as written in the grant; on the Spells tab the row's strong title.
 */
const NAME_BUTTON: Record<SpellRowSurface, (muted: boolean) => string> = {
  play: (muted) =>
    `min-h-6 min-w-6 max-w-full text-left ${NAME} ${RULES} underline-offset-2 ${
      muted ? 'text-ink-muted' : ''
    }`,
  granted: () =>
    `min-h-6 min-w-6 max-w-full break-words text-left capitalize ${RULES} underline-offset-2`,
  spells: (muted) =>
    `min-h-6 min-w-6 wrap-anywhere text-left text-body-strong ${RULES} underline-offset-4 ${
      muted ? 'text-ink-muted' : ''
    }`,
};

/** The name and its marks: they follow it, and wrap below it rather than squeeze it. */
const TITLE_LINE: Record<SpellRowSurface, string> = {
  play: 'flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5',
  granted: 'flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5',
  spells: 'flex flex-wrap items-center gap-x-1.5 gap-y-0.5',
};
