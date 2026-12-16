import { Brain, ChevronDown, Search } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { hasSpellAttack } from '@/data5e/spellFacts';
import { SpellSlots, slotsLeft } from '@/features/sheet/SpellSlots';
import { EndButton, NoSpellsCue, SaveDcBadge } from '@/features/sheet/spellcastingMarks';
import { plural } from '@/lib/describeRemoval';
import { setSpellFiltersOpen, useSpellFiltersOpen } from '@/lib/playPrefs';
import { signed } from '@/lib/signed';
import { saveDcLoweredBy, saveDcRaisedBy } from '@/play/effectsInPlay';
import { spellAttackModifiers } from '@/play/spellAttacks';
import { Badge } from '@/ui/Badge';
import { ButtonCount, buttonClass } from '@/ui/Button';
import { EconomyIcon } from '@/ui/EconomyIcon';
import { FilterToggles } from '@/ui/FilterToggles';
import { RitualIcon } from '@/ui/RitualIcon';
import { cardClass } from '@/ui/surfaces';
import { fieldClass } from '@/ui/TextField';
import { PendingSpellRow } from './PendingSpellRow';
import { PlaySection } from './PlaySection';
import { SpellRowLine } from './SpellRowLine';
import {
  filterSpellRows,
  NO_SPELL_FILTERS,
  type PlaySpellRow,
  playSpellRows,
  SPELLS_BEFORE_FILTER,
  type SpellFilters,
  type SpellTime,
  type SpellTrait,
  spellAttackTest,
  spellFilterOptions,
  spellRowModel,
} from './spellRows';
import { LINK } from './styles';
import { usePlay } from './usePlay';

/** The casting-time chips' words (DS-001 FilterChips), short beside their marks. */
const TIME_WORDS: Record<SpellTime, string> = {
  action: 'Action',
  bonus: 'Bonus',
  reaction: 'Reaction',
  longer: 'Longer',
};

const TRAIT_WORDS: Record<SpellTrait, string> = {
  concentration: 'Concentration',
  ritual: 'Ritual',
};

/**
 * Every casting class's spells in one card (DS-001 SpellRow, "On Play"): named
 * for its class, or "Spellcasting" when more than one class casts; the save DC
 * and attack once, or per class when they differ; the slots once at the top;
 * then the spells to cast, past six with a search field and filter chips.
 */
export function SpellcastingCard() {
  const {
    sheet,
    doc,
    update,
    spellsSettling,
    built,
    lookups: { spellEntity, spellLevelOf, spellConcentrationOf },
    rolls: { attackCue },
    cast: { alwaysPrepared, classSpellCast },
  } = usePlay();
  const play = doc.play;
  const blocks = sheet.spellcasting;
  const [filters, setFilters] = useState<SpellFilters>(NO_SPELL_FILTERS);
  const first = blocks[0];
  if (first === undefined) return null;

  const { rows, unprepared } = playSpellRows({
    blocks,
    doc,
    sheet,
    spellEntity,
    spellLevelOf,
    concentrationOf: spellConcentrationOf,
    alwaysPrepared,
    classSpellCast,
  });
  // The leveled pool is every class's: the first class with slots draws it, and
  // the others' pact slots and arcana join its grid.
  const slotIdx = Math.max(
    0,
    blocks.findIndex((b) => b.slots.some((n) => n > 0)),
  );
  const slotBlock = blocks[slotIdx] ?? first;
  // One DC and attack when every class casts with the same; else each its own.
  const same = blocks.every(
    (b) => b.saveDc.value === first.saveDc.value && b.attackMod.value === first.attackMod.value,
  );
  const union = (lists: ReadonlyArray<readonly string[]>) => [...new Set(lists.flat())];
  // A leveled spell ready to cast, else the line below says none is prepared:
  // an always-prepared grant's row counts.
  const anyPrepared =
    alwaysPrepared.size > 0 || rows.some((r) => r.ritual !== 'only' && r.entity?.level !== 0);

  const filterable = rows.length > SPELLS_BEFORE_FILTER;
  const options = spellFilterOptions(rows, blocks);
  // A chip that goes takes its choice with it, and the search goes with the
  // bar, so neither comes back on its own when they do. Not while the spell
  // files settle: rows waiting on their data offer no chips yet.
  const on: SpellFilters = filterable
    ? {
        times: filters.times.filter((t) => options.times.includes(t)),
        levels: filters.levels.filter((l) => options.levels.includes(l)),
        traits: filters.traits.filter((t) => options.traits.includes(t)),
        classes: filters.classes.filter((c) => options.classes.some((o) => o.uid === c)),
        query: filters.query,
      }
    : NO_SPELL_FILTERS;
  if (
    !spellsSettling &&
    (on.times.length !== filters.times.length ||
      on.levels.length !== filters.levels.length ||
      on.traits.length !== filters.traits.length ||
      on.classes.length !== filters.classes.length ||
      on.query !== filters.query)
  ) {
    setFilters(on);
  }
  const shown = filterSpellRows(rows, on);
  // Folded, the heading says what is left to cast with, as the grid counts it.
  const slots = slotsLeft(blocks, play);

  return (
    <PlaySection
      charId={doc.id}
      id="spellcasting"
      title={blocks.length === 1 ? `${first.className} spellcasting` : 'Spellcasting'}
      summary={
        slots.total > 0 ? `${plural(slots.left, 'slot')} left` : plural(rows.length, 'spell')
      }
      aside={
        same ? (
          <span className="flex flex-wrap gap-1">
            <SaveDcBadge
              value={first.saveDc.value}
              raisedBy={union(blocks.map((b) => saveDcRaisedBy(b, built)))}
              loweredBy={union(blocks.map((b) => saveDcLoweredBy(b, built)))}
            />
            <Badge tone="arcane">
              Attack <strong>{signed(first.attackMod.value)}</strong>
            </Badge>
          </span>
        ) : (
          <span className="flex flex-col items-end gap-1">
            {blocks.map((b) => (
              <span key={b.classUid} className="flex flex-wrap items-center justify-end gap-1">
                <span className="text-caption text-ink-muted">{b.className}</span>
                <SaveDcBadge
                  value={b.saveDc.value}
                  raisedBy={saveDcRaisedBy(b, built)}
                  loweredBy={saveDcLoweredBy(b, built)}
                  short
                />
                <Badge tone="arcane">
                  Atk <strong>{signed(b.attackMod.value)}</strong>
                </Badge>
              </span>
            ))}
          </span>
        )
      }
    >
      <div className={cardClass}>
        <NoSpellsCue sheet={sheet} className="mb-2" />
        <SpellSlots
          block={slotBlock}
          others={blocks.filter((_, i) => i !== slotIdx)}
          play={play}
          update={update}
          showSlots
          shared={blocks.length > 1}
        />

        {(rows.length > 0 || unprepared > 0) && (
          <div className="@container mt-2 flex flex-col gap-1 border-line border-t pt-2 first:mt-0 first:border-t-0 first:pt-0">
            {filterable && (
              <SpellFilterBar charId={doc.id} options={options} on={on} onChange={setFilters} />
            )}
            {rows.some((r) => hasSpellAttack(r.entity)) && attackCue('Spell attacks')}
            {filterable && shown.length === 0 && (
              <p className="text-caption text-ink-muted">No spells match.</p>
            )}
            {shown.map((r) => (
              <PlaySpellLine key={r.key} r={r} />
            ))}
            {unprepared > 0 && (
              <p className="text-caption text-ink-muted">
                {anyPrepared ? `${String(unprepared)} more not prepared. ` : 'No spells prepared. '}
                {/* Relative to the sheet: Play is its index route. */}
                <Link to="spells" className={LINK}>
                  Prepare on Spells
                </Link>
              </p>
            )}
          </div>
        )}
      </div>
    </PlaySection>
  );
}

/**
 * The search field and the filter chips past six spells (DS-001 FilterChips),
 * in two rows: the search with Filters and Clear, then the casting time, which
 * with the search is what a player reaches for mid-fight. Filters opens a
 * panel of the rest (the classes, the levels present, and Concentration and
 * Ritual), open or closed per character on this device. A chip left on in the
 * closed panel still filters, so Filters counts them. Each group is named for
 * spells, apart from the Actions card's casting time.
 */
function SpellFilterBar({
  charId,
  options,
  on,
  onChange,
}: {
  charId: string;
  options: ReturnType<typeof spellFilterOptions>;
  on: SpellFilters;
  onChange: (next: SpellFilters) => void;
}) {
  const open = useSpellFiltersOpen(charId);
  const panelId = useId();
  const search = useRef<HTMLInputElement>(null);
  const panel =
    options.classes.length > 0 || options.levels.length > 0 || options.traits.length > 0;
  const panelOn = on.classes.length + on.levels.length + on.traits.length;
  const anyOn = panelOn > 0 || on.times.length > 0 || on.query !== '';
  return (
    <div className="mb-1 flex flex-col gap-1">
      {/* The buttons wrap below the field rather than squeeze it, as a pair,
          so Clear stays beside Filters wherever the two fit. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-40">
          <Search
            size={20}
            aria-hidden="true"
            className="pointer-events-none absolute top-3.5 left-3.5 text-ink-muted"
          />
          <input
            ref={search}
            type="search"
            value={on.query}
            onChange={(e) => onChange({ ...on, query: e.target.value })}
            aria-label="Search spells"
            placeholder="Search spells"
            className={`${fieldClass} pl-10.5`}
          />
        </div>
        {(panel || anyOn) && (
          <div className="flex flex-wrap items-center gap-2">
            {panel && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                onClick={() => setSpellFiltersOpen(charId, !open)}
                className={buttonClass({ variant: 'outline', size: 'sm' })}
              >
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className={`shrink-0 transition-transform duration-200 ease-arrive ${
                    open ? '' : '-rotate-90'
                  }`}
                />
                Filters
                {panelOn > 0 && (
                  <>
                    {' '}
                    <ButtonCount>{panelOn}</ButtonCount>
                    <span className="sr-only"> on</span>
                  </>
                )}
              </button>
            )}
            {anyOn && (
              <button
                type="button"
                onClick={() => {
                  onChange(NO_SPELL_FILTERS);
                  // Clear goes with what it cleared; the search takes the focus.
                  search.current?.focus();
                }}
                className={buttonClass({ variant: 'ghost', size: 'sm' })}
              >
                Clear
              </button>
            )}
          </div>
        )}
      </div>
      {options.times.length > 0 && (
        <FilterToggles
          label="Spells by casting time"
          options={options.times.map((t) => ({
            value: t,
            label: TIME_WORDS[t],
            ...(t === 'longer' ? {} : { icon: <EconomyIcon economy={t} /> }),
          }))}
          value={on.times}
          onChange={(times) => onChange({ ...on, times })}
        />
      )}
      {panel && open && (
        <div id={panelId} className="flex flex-col gap-1">
          {options.classes.length > 0 && (
            <FilterToggles
              label="Spells by class"
              options={options.classes.map((c) => ({ value: c.uid, label: c.name }))}
              value={on.classes}
              onChange={(classes) => onChange({ ...on, classes })}
            />
          )}
          {options.levels.length > 0 && (
            <FilterToggles
              label="Spells by level"
              options={options.levels.map((l) => ({
                value: String(l),
                label: l === 0 ? 'Cantrips' : String(l),
                ...(l === 0 ? {} : { name: `Level ${String(l)}` }),
              }))}
              value={on.levels.map(String)}
              onChange={(levels) => onChange({ ...on, levels: levels.map(Number) })}
            />
          )}
          {options.traits.length > 0 && (
            <FilterToggles
              label="Spells by concentration and ritual"
              options={options.traits.map((t) => ({
                value: t,
                label: TRAIT_WORDS[t],
                icon:
                  t === 'ritual' ? (
                    <RitualIcon size={14} />
                  ) : (
                    <Brain size={14} aria-hidden="true" />
                  ),
              }))}
              value={on.traits}
              onChange={(traits) => onChange({ ...on, traits })}
            />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One spell to cast (`SpellRowLine`): its level, its turn-economy mark in the
 * rail, its name, its marks, and its class where it has a row for another
 * class too. Its class pays for it (`classSpellCast`). While concentrating on
 * it, Cast becomes End.
 */
function PlaySpellLine({ r }: { r: PlaySpellRow }) {
  const {
    doc,
    update,
    spellsSettling,
    force: { limits, attackChipWear, castWear, hpNow },
    rolls: { rollAttack },
    cast: { classSpellCast },
    lookups: { spellOutsideFreeRules },
  } = usePlay();
  const { ref, entity, block, ritual } = r;
  const ritualOnly = ritual === 'only';
  const subtitle = `${block.className} spell${ritualOnly ? ' · ritual' : ''}`;
  if (entity === undefined && spellsSettling) {
    return (
      <PendingSpellRow
        name={ref.name}
        source={ref.source}
        version={doc.rulesVersion}
        subtitle={subtitle}
        className="min-h-10"
      />
    );
  }
  const cast = { ...classSpellCast(block, ref), ritual };
  const model = spellRowModel(entity, cast, { block }, limits);
  return (
    <SpellRowLine
      surface="play"
      rowKey={r.key}
      name={ref.name}
      source={ref.source}
      version={doc.rulesVersion}
      subtitle={subtitle}
      model={model}
      muted={ritualOnly}
      outsideFreeRules={spellOutsideFreeRules(ref.name, ref.source)}
      chips={{
        cast,
        rollAttack: (a) =>
          rollAttack(
            a.modifier,
            `${ref.name} spell attack`,
            spellAttackTest(a, block.className, block.ability),
            ref.name,
            [],
            undefined,
            spellAttackModifiers(entity)?.critFrom,
          ),
        wear: attackChipWear,
        castWear,
        // Already running, a concentration spell's dice are the slot it was
        // cast with, and rolling them spends nothing more.
        castButton: !model.running,
        castTitle:
          model.level === 0
            ? 'Cast cantrip (marks the action economy its casting time uses)'
            : 'Cast: choose how to cast it',
        castName: r.tag === undefined ? undefined : `Cast ${ref.name} as ${r.tag}`,
      }}
      slots={{
        // The class wraps under the name where both do not fit, and where
        // even its own line is narrower than the badge (a 320px phone, text
        // at 200%: the level and the rail keep their width), it breaks as
        // the name does there rather than run past the row. Capped only
        // there: wider, the badge keeps to one line, and a cap would only
        // push its words out of the pill.
        marks: r.tag !== undefined && (
          <Badge className="@max-[15rem]:h-auto @max-[15rem]:min-h-5.5 @max-[15rem]:max-w-full @max-[15rem]:whitespace-normal @max-[15rem]:wrap-anywhere">
            {r.tag}
          </Badge>
        ),
        trailing: model.running && <EndButton name={ref.name} update={update} hp={hpNow} />,
      }}
    />
  );
}
