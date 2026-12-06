import { AlertTriangle } from 'lucide-react';
import type { CharacterDoc, DerivedSheet, PlayState } from '@/engine/types';
import { RemoveAddedSpell } from '@/features/sheet/AddSpellSheet';
import {
  grantBadgeTitle,
  grantCast,
  grantLimitWords,
  grantRowKey,
  grantUsedUp,
} from '@/features/sheet/castPlan';
import { isConcentratingOn } from '@/features/sheet/castResources';
import { SpellCastChips } from '@/features/sheet/SpellCastChips';
import { SpellInfoSheet } from '@/features/sheet/SpellInfoSheet';
import { spellSaves } from '@/features/sheet/spellMeta';
import { plural } from '@/lib/describeRemoval';
import { signed } from '@/lib/signed';
import type { DocUpdater } from '@/stores/characterSession';
import { Badge, badgeClass } from '@/ui/Badge';
import { cardClass } from '@/ui/surfaces';
import type { AttackRolls } from './attackRolls';
import type { Casting } from './casting';
import { fmt } from './fmt';
import type { InForce } from './inForce';
import { PendingSpellRow } from './PendingSpellRow';
import { PlaySection } from './PlaySection';
import type { SpellLookups } from './spellLookups';
import { NAME, ROW, ROW_ACTIONS, ROW_NAME, ROW_NAME_WIDE, RULES } from './styles';

/** Innate and granted spells, each cast per its own rules (no slots). */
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
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  play: PlayState;
  update: DocUpdater;
  spellsSettling: boolean;
} & Pick<SpellLookups, 'spellEntity' | 'hasSpellAttack' | 'spellRange' | 'spellHasVerbal'> &
  Pick<InForce, 'limits' | 'attackChipWear' | 'castWear'> &
  Pick<AttackRolls, 'rollAttack' | 'attackCue'> &
  Pick<Casting, 'grantSpellCast'>) {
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
          return (
            <div
              key={grantRowKey(g)}
              className={`min-h-11 ${ROW} border-line border-b py-1.5 last:border-b-0`}
            >
              <div className={g.ability !== undefined ? ROW_NAME : ROW_NAME_WIDE}>
                <SpellInfoSheet
                  name={g.name}
                  source={g.source}
                  version={doc.rulesVersion}
                  subtitle={subtitle}
                  footer={g.added ? <RemoveAddedSpell name={g.name} update={update} /> : undefined}
                  trigger={
                    // Name and badges on one line while there is room;
                    // with large text the badges wrap under the name. An
                    // added spell's mark is too long to share the line
                    // with a short name and its uses, so its badges wrap.
                    <button
                      type="button"
                      className={`flex min-h-6 min-w-0 ${
                        g.ability !== undefined ? 'flex-1' : 'grow'
                      } flex-wrap items-center gap-1.5 text-left ${
                        g.added ? '' : '@min-[15rem]:flex-nowrap'
                      }`}
                    >
                      <span className={`min-w-0 capitalize ${NAME} ${RULES} underline-offset-2`}>
                        {g.name}
                      </span>
                      {g.usage === 'prepared' && (
                        <Badge className="shrink-0">Always prepared</Badge>
                      )}
                      {g.added && (
                        <Badge tone="guide" className="shrink-0">
                          Outside your class
                        </Badge>
                      )}
                      {remaining !== undefined && limited !== undefined && (
                        <span
                          title={grantBadgeTitle(g.usage, g.origin, depleted)}
                          // Uses left of an innate spell are magic's to spend,
                          // so `arcane`; spent, a neutral badge.
                          className={`shrink-0 ${badgeClass(depleted ? 'neutral' : 'arcane')}`}
                        >
                          {remaining}/{limited.max} {grantLimitWords(g.usage)}
                        </span>
                      )}
                    </button>
                  }
                />
                <span
                  className={`${
                    g.ability !== undefined ? 'shrink-0' : 'ml-auto min-w-0'
                  } text-caption text-ink-muted`}
                >
                  {g.ability !== undefined ? g.ability.toUpperCase() : g.origin}
                </span>
                {limits.noVerbal.length > 0 && spellHasVerbal(g.name, g.source) && (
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
                          expr: `1d20${fmt(attackModifier)}`,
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
