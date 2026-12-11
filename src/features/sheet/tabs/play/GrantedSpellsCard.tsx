import { AlertTriangle } from 'lucide-react';
import { diceMod } from '@/dice/expr';
import type { CharacterDoc, DerivedSheet, PlayState } from '@/engine/types';
import { RemoveAddedSpell } from '@/features/sheet/AddSpellSheet';
import {
  grantBadgeTitle,
  grantCast,
  grantLimitWords,
  grantRowKey,
  grantUsedUp,
} from '@/features/sheet/castPlan';
import { castingEconomy, isConcentratingOn, longCastTime } from '@/features/sheet/castResources';
import { SpellCastChips } from '@/features/sheet/SpellCastChips';
import { SpellInfoSheet } from '@/features/sheet/SpellInfoSheet';
import { ConcentrationMark } from '@/features/sheet/spellcastingMarks';
import { spellSaves } from '@/features/sheet/spellMeta';
import { plural } from '@/lib/describeRemoval';
import { signed } from '@/lib/signed';
import type { DocUpdater } from '@/stores/characterSession';
import { Badge, badgeClass } from '@/ui/Badge';
import { EconomyMark } from '@/ui/EconomyIcon';
import { Pips } from '@/ui/Pips';
import { RitualMark } from '@/ui/RitualIcon';
import { cardClass } from '@/ui/surfaces';
import type { AttackRolls } from './attackRolls';
import type { Casting } from './casting';
import { rowPoolKeys } from './grantPools';
import type { InForce } from './inForce';
import { PendingSpellRow } from './PendingSpellRow';
import { PlaySection } from './PlaySection';
import type { Payments } from './payments';
import type { SpellLookups } from './spellLookups';
import { ROW, ROW_ACTIONS, RULES } from './styles';

/**
 * Innate and granted spells, each cast per its own rules (no slots). A row is
 * a spell row's first line (the turn-economy mark in its rail, then its name,
 * the Brain and the ritual mark), and under it where the spell comes from. A spell's own
 * pool (`rowPoolKeys`) is spent and given back from its row's pips; any other
 * pool it casts from (an item's charges, a feature's) is a badge here and a
 * row in Resources.
 */
export function GrantedSpellsCard({
  sheet,
  doc,
  play,
  update,
  spellsSettling,
  spellEntity,
  hasSpellAttack,
  spellRange,
  spellHasVerbal,
  limits,
  attackChipWear,
  castWear,
  rollAttack,
  attackCue,
  grantSpellCast,
  usedOf,
  setUsed,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  play: PlayState;
  update: DocUpdater;
  spellsSettling: boolean;
} & Pick<SpellLookups, 'spellEntity' | 'hasSpellAttack' | 'spellRange' | 'spellHasVerbal'> &
  Pick<InForce, 'limits' | 'attackChipWear' | 'castWear'> &
  Pick<AttackRolls, 'rollAttack' | 'attackCue'> &
  Pick<Casting, 'grantSpellCast'> &
  Pick<Payments, 'usedOf' | 'setUsed'>) {
  const held = rowPoolKeys(sheet.grantedSpells);
  return (
    <PlaySection
      charId={doc.id}
      id="granted-spells"
      title="Innate & granted spells"
      summary={plural(sheet.grantedSpells.length, 'spell')}
    >
      <div className={`@container flex flex-col gap-1 ${cardClass}`}>
        {sheet.grantedSpells.some(
          (g) =>
            grantCast(g, sheet).attack !== undefined &&
            hasSpellAttack(spellEntity(g.name, g.source)),
        ) && attackCue('Spell attacks')}
        {sheet.grantedSpells.map((g) => {
          const entity = spellEntity(g.name, g.source);
          const subtitle = `${g.origin}${g.usage === 'prepared' ? ' · always prepared' : ''}`;
          if (entity === undefined && spellsSettling) {
            return (
              <PendingSpellRow
                key={grantRowKey(g)}
                name={g.name}
                source={g.source}
                version={doc.rulesVersion}
                subtitle={subtitle}
                className="min-h-11 border-line border-b py-1.5 last:border-b-0"
              />
            );
          }
          const numbers = grantCast(g, sheet);
          const attackModifier = numbers.attack;
          const running = isConcentratingOn(play, g.name);
          const { cast, remaining, limited } = grantSpellCast(g);
          const hasAttack = attackModifier !== undefined && hasSpellAttack(entity);
          // Rolling dice is always allowed, but a spent grant must not go
          // on marking your action and your concentration: most limited
          // spells cast through a roll chip rather than the Cast button, so
          // guarding only the button would leave the limit unenforced for
          // every one of them.
          const depleted = remaining !== undefined && remaining <= 0;
          const usedUp = grantUsedUp(cast, remaining);
          // Its own pool's uses are its pips; another pool's (charges, a
          // feature's) a badge, since Resources holds that pool.
          const ownPool = limited !== undefined && held.has(limited.key);
          // A spell cast only as a ritual takes 10 minutes longer, so it takes
          // no slice of the turn and its rail stays empty, as a spell row's
          // does (`spellRows.ts`).
          const economy = cast.ritual === 'only' ? undefined : castingEconomy(entity);
          const longTime = longCastTime(entity);
          const noVerbal = limits.noVerbal.length > 0 && spellHasVerbal(g.name, g.source);
          return (
            <div
              key={grantRowKey(g)}
              data-grant-row={grantRowKey(g)}
              className={`min-h-11 ${ROW} border-line border-b py-1.5 last:border-b-0`}
            >
              {/* The rail and the name's column hold together, so the rail
                  never drops above the name where the row wraps; the name
                  keeps its 10rem beside the rail's fixed 16px and the gap. */}
              <div className="flex min-w-0 flex-1 basis-[calc(10.5rem_+_16px)] items-start gap-2">
                {/* The rail (plan PR 15): the mark before the name, as on a
                    spell row, but level with the name's first line rather
                    than centred on the row, since the source line under the
                    name is part of the row here; ink for a bonus action or
                    reaction, ink-muted for an action, empty for a longer
                    cast or one cast only as a ritual. The card has no level
                    column, so the rail is at the row's edge. */}
                <span
                  data-mark-rail=""
                  className="flex h-6 w-[16px] shrink-0 items-center justify-center"
                >
                  {economy !== undefined && (
                    <EconomyMark
                      economy={economy}
                      className={economy === 'action' ? 'text-ink-muted' : 'text-ink'}
                    />
                  )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  {/* The name wraps rather than being cut short; the marks
                    follow it, and wrap below it rather than squeeze it. */}
                  <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <SpellInfoSheet
                      name={g.name}
                      source={g.source}
                      version={doc.rulesVersion}
                      subtitle={subtitle}
                      footer={
                        g.added ? <RemoveAddedSpell name={g.name} update={update} /> : undefined
                      }
                      trigger={
                        <button
                          type="button"
                          className={`min-h-6 min-w-6 max-w-full break-words text-left capitalize ${RULES} underline-offset-2`}
                        >
                          {g.name}
                        </button>
                      }
                    />
                    {longTime !== undefined && (
                      <span className="shrink-0 text-caption text-ink-muted">{longTime}</span>
                    )}
                    {cast.info.concentration && <ConcentrationMark on={running} />}
                    {/* Only where its Cast offers a ritual: an always-prepared
                      grant's, as its class casts one. */}
                    {cast.ritual !== undefined && <RitualMark only={cast.ritual === 'only'} />}
                    {noVerbal && (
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
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-ink-muted">
                    <span className="min-w-0 break-words">
                      {g.origin}
                      {g.ability !== undefined && ` · ${g.ability.toUpperCase()}`}
                    </span>
                    {/* "Always", as the Spells tab's badge reads: the full
                        words did not fit beside the origin, the rail and a
                        row's DC and Cast chips at 380px, and took a third
                        line. A screen reader hears them whole. */}
                    {g.usage === 'prepared' && (
                      <Badge className="shrink-0" title="Always prepared">
                        Always<span className="sr-only"> prepared</span>
                      </Badge>
                    )}
                    {g.added && (
                      <Badge tone="guide" className="shrink-0">
                        Outside your class
                      </Badge>
                    )}
                    {remaining !== undefined && limited !== undefined && !ownPool && (
                      <span
                        title={grantBadgeTitle(g.usage, g.origin, depleted)}
                        // Uses left of an innate spell are magic's to spend,
                        // so `arcane`; spent, a neutral badge.
                        className={`shrink-0 ${badgeClass(depleted ? 'neutral' : 'arcane')}`}
                      >
                        {remaining}/{limited.max} {grantLimitWords(g.usage)}
                      </span>
                    )}
                    {ownPool && limited !== undefined && (
                      // Its count wraps under the pips where both do not fit
                      // (a few uses, large text), rather than run off the card.
                      <span className="flex min-w-0 max-w-full flex-wrap items-center">
                        <Pips
                          total={limited.max}
                          spent={usedOf(limited.key)}
                          onChange={(next) => setUsed(limited.key, next)}
                          label={(use) => `${limited.label} use ${use}`}
                          tone="arcane"
                          title={`${remaining} of ${limited.max} left`}
                        />
                        <span
                          title={grantBadgeTitle(g.usage, g.origin, depleted)}
                          className="pl-1 tabular-nums"
                        >
                          {remaining} of {limited.max} {grantLimitWords(g.usage)}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <span className={`${ROW_ACTIONS} gap-1`}>
                {spellSaves(entity).length > 0 && numbers.dc !== undefined && (
                  <Badge tone="arcane">DC {numbers.dc}</Badge>
                )}
                <SpellCastChips
                  cast={cast}
                  running={running}
                  runningLevel={play.concentratingOn?.level}
                  usedUp={usedUp}
                  attack={
                    hasAttack
                      ? {
                          expr: `1d20${diceMod(attackModifier)}`,
                          display: `Atk ${signed(attackModifier)}`,
                          roller: rollAttack(
                            attackModifier,
                            `${g.name} spell attack`,
                            {
                              kind: 'attack',
                              attack: 'spell',
                              className: g.className,
                              ability: g.ability,
                              ...spellRange(entity),
                            },
                            g.name,
                          ),
                        }
                      : undefined
                  }
                  wear={attackChipWear}
                  castWear={castWear}
                  castTitle={
                    cast.block === undefined && limited === undefined
                      ? 'Cast (marks the action economy its casting time uses)'
                      : 'Cast: choose how to cast it'
                  }
                />
              </span>
            </div>
          );
        })}
      </div>
    </PlaySection>
  );
}
