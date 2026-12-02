import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router';
import type { CharacterDoc, DerivedSheet, PlayState, SpellcastingBlock } from '@/engine/types';
import { ritualWay } from '@/features/sheet/castPlan';
import { isConcentratingOn } from '@/features/sheet/castResources';
import { saveDcLoweredBy, saveDcRaisedBy } from '@/features/sheet/effectsInPlay';
import { SpellCastChips } from '@/features/sheet/SpellCastChips';
import { SpellInfoSheet } from '@/features/sheet/SpellInfoSheet';
import { SpellSlots } from '@/features/sheet/SpellSlots';
import { NoSpellsCue, SaveDcBadge } from '@/features/sheet/spellcastingMarks';
import { signed } from '@/lib/signed';
import type { DocUpdater } from '@/stores/characterSession';
import { Badge } from '@/ui/Badge';
import { cardClass } from '@/ui/surfaces';
import type { AttackRolls } from './attackRolls';
import type { Casting } from './casting';
import { fmt } from './fmt';
import type { InForce } from './inForce';
import { PendingSpellRow } from './PendingSpellRow';
import type { SpellLookups } from './spellLookups';
import { LINK, NAME, ROW, ROW_ACTIONS, ROW_NAME, RULES } from './styles';

/** A casting class's card: its save DC and attack, its slots, and its spells to cast. */
export function SpellcastingCard({
  sc,
  scIdx,
  sheet,
  doc,
  play,
  update,
  spellsSettling,
  spellEntity,
  spellLevelOf,
  hasSpellAttack,
  spellRange,
  spellHasVerbal,
  built,
  limits,
  attackChipWear,
  castWear,
  rollAttack,
  attackCue,
  alwaysPrepared,
  classSpellCast,
}: {
  sc: SpellcastingBlock;
  scIdx: number;
  sheet: DerivedSheet;
  doc: CharacterDoc;
  play: PlayState;
  update: DocUpdater;
  spellsSettling: boolean;
} & Pick<
  SpellLookups,
  'spellEntity' | 'spellLevelOf' | 'hasSpellAttack' | 'spellRange' | 'spellHasVerbal'
> &
  Pick<InForce, 'built' | 'limits' | 'attackChipWear' | 'castWear'> &
  Pick<AttackRolls, 'rollAttack' | 'attackCue'> &
  Pick<Casting, 'alwaysPrepared' | 'classSpellCast'>) {
  return (
    <section className={cardClass}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="text-heading">{sc.className} spellcasting</span>
        <span className="flex flex-wrap gap-1">
          <SaveDcBadge
            value={sc.saveDc.value}
            raisedBy={saveDcRaisedBy(sc, built)}
            loweredBy={saveDcLoweredBy(sc, built)}
          />
          <Badge tone="arcane">
            Attack <strong>{signed(sc.attackMod.value)}</strong>
          </Badge>
        </span>
      </div>
      <NoSpellsCue sheet={sheet} className="mb-2" />
      <SpellSlots
        block={sc}
        play={play}
        update={update}
        showSlots={scIdx === sheet.spellcasting.findIndex((b) => b.slots.some((n) => n > 0))}
        shared={sheet.spellcasting.length > 1}
      />

      {/* Known / prepared spells, castable right here */}
      {(() => {
        const state = doc.spellcasting[sc.classUid];
        if (state === undefined || state.known.length === 0) return null;
        const preparedUids = new Set(
          state.prepared.map((r) => `${r.name}|${r.source}`.toLowerCase()),
        );
        // A class that prepares its spells casts those here, and a
        // wizard's unprepared rituals as rituals; the rest wait on Spells,
        // a tap from preparing. A cantrip is never prepared, always cast,
        // and a spell whose level no file says yet stays, as it was.
        const prepares = sc.mode === 'prepared' || sc.mode === 'spellbook';
        let unprepared = 0;
        const rows = state.known.flatMap((ref) => {
          const entity = spellEntity(ref.name, ref.source);
          const prepared =
            !prepares ||
            typeof entity?.level !== 'number' ||
            entity.level === 0 ||
            preparedUids.has(`${ref.name}|${ref.source}`.toLowerCase());
          const ritual = ritualWay(sheet, sc, entity, doc.rulesVersion, prepared);
          if (prepared || ritual === 'only') return [{ ref, entity, ritual }];
          // Always prepared too: its grant's row below casts it.
          if (!alwaysPrepared.has(ref.name.toLowerCase())) unprepared += 1;
          return [];
        });
        // Sorted by level (cantrips first), then name — not alphabetically.
        rows.sort(
          (a, b) =>
            spellLevelOf(a.ref.name, a.ref.source) - spellLevelOf(b.ref.name, b.ref.source) ||
            a.ref.name.localeCompare(b.ref.name),
        );
        // A leveled spell ready to cast, else the line below says none is
        // prepared: an always-prepared grant's row counts.
        const anyPrepared =
          alwaysPrepared.size > 0 || rows.some((r) => r.ritual !== 'only' && r.entity?.level !== 0);
        return (
          <div className="@container mt-2 flex flex-col gap-1 border-line border-t pt-2">
            {rows.some((r) => hasSpellAttack(r.entity)) && attackCue('Spell attacks')}
            {rows.map(({ ref, entity, ritual }) => {
              const uid = `${ref.name}|${ref.source}`.toLowerCase();
              const ritualOnly = ritual === 'only';
              const prepared = preparedUids.has(uid);
              const tag = prepared ? 'prepared' : ritualOnly ? 'ritual' : undefined;
              const subtitle = `${sc.className} spell${tag === undefined ? '' : ` · ${tag}`}`;
              const level = spellLevelOf(ref.name, ref.source);
              if (entity === undefined && spellsSettling) {
                return (
                  <PendingSpellRow
                    key={uid}
                    name={ref.name}
                    source={ref.source}
                    version={doc.rulesVersion}
                    subtitle={subtitle}
                    className="min-h-10"
                  />
                );
              }
              // Already running, a concentration spell's dice are the slot it
              // was cast with, and rolling them spends nothing more.
              const running = isConcentratingOn(play, ref.name);
              const hasAttack = hasSpellAttack(entity);
              const cast = { ...classSpellCast(sc, ref), ritual };
              return (
                <div key={uid} className={`min-h-10 ${ROW}`}>
                  <div className={ROW_NAME}>
                    <span className="w-6 shrink-0 text-caption text-ink-muted">
                      {typeof entity?.level !== 'number' ? (
                        <span title="Level unknown: this spell isn't in the downloaded data">
                          ?<span className="sr-only"> level unknown</span>
                        </span>
                      ) : level === 0 ? (
                        'c'
                      ) : (
                        `L${level}`
                      )}
                    </span>
                    <SpellInfoSheet
                      name={ref.name}
                      source={ref.source}
                      version={doc.rulesVersion}
                      subtitle={subtitle}
                      trigger={
                        <button
                          type="button"
                          className={`min-h-6 min-w-0 flex-1 text-left ${NAME} ${RULES} underline-offset-2 ${
                            ritualOnly ? 'text-ink-muted' : ''
                          }`}
                        >
                          {ref.name}
                          {/* Where the name wraps, `wbr` lets the tag move
                                  to the next line whole rather than break
                                  mid-word, with no space added to the name.
                                  Hidden where the name truncates, since
                                  Chromium breaks at a `wbr` even then. */}
                          {tag !== undefined && (
                            <>
                              <wbr className="@min-[15rem]:hidden" />
                              <span className="ml-1.5 text-arcane text-caption">{tag}</span>
                            </>
                          )}
                        </button>
                      }
                    />
                    {limits.noVerbal.length > 0 && spellHasVerbal(ref.name, ref.source) && (
                      <span
                        className="shrink-0 text-guide"
                        title={`${limits.noVerbal.join(', ')}: you can't speak, and this spell has a verbal component`}
                      >
                        <AlertTriangle size={14} />
                        <span className="sr-only">
                          {`${limits.noVerbal.join(', ')}: you can't speak, and this spell has a verbal component`}
                        </span>
                      </span>
                    )}
                  </div>
                  <span className={`${ROW_ACTIONS} gap-1`}>
                    <SpellCastChips
                      cast={cast}
                      running={running}
                      runningLevel={play.concentratingOn?.level}
                      attack={
                        hasAttack
                          ? {
                              expr: `1d20${fmt(sc.attackMod.value)}`,
                              display: `Atk ${signed(sc.attackMod.value)}`,
                              roller: rollAttack(
                                sc.attackMod.value,
                                `${ref.name} spell attack`,
                                {
                                  kind: 'attack',
                                  attack: 'spell',
                                  className: sc.className,
                                  ability: sc.ability,
                                  ...spellRange(entity),
                                },
                                ref.name,
                              ),
                            }
                          : undefined
                      }
                      wear={attackChipWear}
                      castWear={castWear}
                      castTitle={
                        level === 0
                          ? 'Cast cantrip (marks the action economy its casting time uses)'
                          : 'Cast: choose how to cast it'
                      }
                    />
                  </span>
                </div>
              );
            })}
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
        );
      })()}
    </section>
  );
}
