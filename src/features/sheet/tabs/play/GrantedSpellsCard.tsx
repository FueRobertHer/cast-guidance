import { hasSpellAttack } from '@/data5e/spellFacts';
import { RemoveAddedSpell } from '@/features/sheet/AddSpellSheet';
import {
  grantBadgeTitle,
  grantCast,
  grantLimitWords,
  grantRowKey,
  grantUsedUp,
} from '@/features/sheet/castPlan';
import { grantedSpellName, spellSaves } from '@/features/sheet/spellMeta';
import { plural } from '@/lib/describeRemoval';
import { spellAttackModifiers } from '@/play/spellAttacks';
import { Badge } from '@/ui/Badge';
import { cardClass } from '@/ui/surfaces';
import { rowPoolKeys } from './grantPools';
import { PendingSpellRow } from './PendingSpellRow';
import { PlaySection } from './PlaySection';
import { POOL_PIPS_MAX, PoolControl } from './PoolControl';
import { GrantUsesBadge, SpellRowLine } from './SpellRowLine';
import { spellAttackTest, spellRowModel } from './spellRows';
import { usePlay } from './usePlay';

/**
 * Innate and granted spells, each cast per its own rules (no slots). A row is
 * a spell row's first line (`SpellRowLine`: the turn-economy mark in its rail,
 * then its name, the Brain and the ritual mark), and under it where the spell
 * comes from. A spell's own pool (`rowPoolKeys`) is spent and given back on
 * its row (`PoolControl`); any other pool it casts from (an item's charges, a
 * feature's) is a badge here and a row in Resources.
 */
export function GrantedSpellsCard() {
  const {
    sheet,
    doc,
    update,
    spellsSettling,
    lookups: { spellEntity, spellOutsideFreeRules },
    force: { limits, attackChipWear, castWear },
    rolls: { rollAttack, attackCue },
    cast: { grantSpellCast },
    pay: { usedOf, setUsed },
  } = usePlay();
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
          const name = grantedSpellName(entity, g.name);
          const subtitle = `${g.origin}${g.usage === 'prepared' ? ' · always prepared' : ''}`;
          if (entity === undefined && spellsSettling) {
            return (
              <PendingSpellRow
                key={grantRowKey(g)}
                name={name}
                source={g.source}
                version={doc.rulesVersion}
                subtitle={subtitle}
                className="min-h-11 border-line border-b py-1.5 last:border-b-0"
              />
            );
          }
          const numbers = grantCast(g, sheet);
          const { cast, remaining, limited } = grantSpellCast(g);
          const model = spellRowModel(entity, cast, { grant: g }, limits);
          // Rolling dice is always allowed, but a spent grant must not go
          // on marking your action and your concentration: most limited
          // spells cast through a roll chip rather than the Cast button, so
          // guarding only the button would leave the limit unenforced for
          // every one of them.
          const depleted = remaining !== undefined && remaining <= 0;
          // Its own pool's uses are its control; another pool's (charges, a
          // feature's) a badge, since Resources holds that pool.
          const ownPool = limited !== undefined && held.has(limited.key);
          const pool = ownPool && limited !== undefined && (
            <PoolControl
              label={limited.label}
              max={limited.max}
              used={usedOf(limited.key)}
              onSet={(next) => setUsed(limited.key, next)}
              tone="arcane"
              frame={(pips) => (
                // Its count wraps under the pips where both do not fit (a few
                // uses, large text), rather than run off the card.
                <span className="flex min-w-0 max-w-full flex-wrap items-center">
                  {pips}
                  <span
                    title={grantBadgeTitle(g.usage, g.origin, depleted)}
                    className="pl-1 tabular-nums"
                  >
                    {remaining} of {limited.max} {grantLimitWords(g.usage)}
                  </span>
                </span>
              )}
            />
          );
          // Pips stay in the line under the name; a stepper takes a line of
          // its own across the row, as in Resources, since its five controls
          // do not fit beside the Cast chip on a phone.
          const stepper = ownPool && limited !== undefined && limited.max > POOL_PIPS_MAX;
          return (
            <SpellRowLine
              key={grantRowKey(g)}
              surface="granted"
              rowKey={grantRowKey(g)}
              name={name}
              source={g.source}
              version={doc.rulesVersion}
              subtitle={subtitle}
              rulesFooter={g.added ? <RemoveAddedSpell name={g.name} update={update} /> : undefined}
              model={model}
              outsideFreeRules={spellOutsideFreeRules(g.name, g.source)}
              chips={{
                cast,
                rollAttack: (a) =>
                  rollAttack(
                    a.modifier,
                    `${name} spell attack`,
                    spellAttackTest(a, g.className, g.ability),
                    name,
                    [],
                    undefined,
                    spellAttackModifiers(entity)?.critFrom,
                  ),
                wear: attackChipWear,
                castWear,
                usedUp: grantUsedUp(cast, remaining),
                castTitle:
                  cast.block === undefined && limited === undefined
                    ? 'Cast (marks the action economy its casting time uses)'
                    : 'Cast: choose how to cast it',
              }}
              slots={{
                under: (
                  <>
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
                      <GrantUsesBadge
                        usage={g.usage}
                        origin={g.origin}
                        remaining={remaining}
                        max={limited.max}
                      />
                    )}
                    {!stepper && pool}
                  </>
                ),
                leading: spellSaves(entity).length > 0 && numbers.dc !== undefined && (
                  <Badge tone="arcane">DC {numbers.dc}</Badge>
                ),
                below: stepper ? pool : undefined,
              }}
            />
          );
        })}
      </div>
    </PlaySection>
  );
}
