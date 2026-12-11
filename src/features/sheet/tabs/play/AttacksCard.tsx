import { diceMod } from '@/dice/expr';
import type { CharacterDoc, DerivedSheet } from '@/engine/types';
import { attackDrop, attackLift, raisedBy } from '@/features/sheet/effectsInPlay';
import type { useSpellData } from '@/features/sheet/spellData';
import { attackSubtitle, damageLabel, weaponInfoEntries } from '@/features/sheet/weaponInfo';
import { plural } from '@/lib/describeRemoval';
import { signed } from '@/lib/signed';
import { FeatureInfoSheet } from '@/ui/FeatureInfoSheet';
import { RollChip } from '@/ui/RollChip';
import { openListClass } from '@/ui/surfaces';
import type { AttackRolls } from './attackRolls';
import type { AttackTurn } from './attackTurn';
import type { InForce } from './inForce';
import { PlaySection } from './PlaySection';
import { NAME, ROW, ROW_ACTIONS, RULES } from './styles';

/** The attacks: a row per weapon, with its attack roll and damage chips. */
export function AttacksCard({
  sheet,
  doc,
  registry,
  built,
  limits,
  attackChipWear,
  limitWarning,
  rollAttack,
  attackDamage,
  weaponTest,
  extraCritDice,
  attackCue,
  powerClaims,
  markAttack,
  nextAttack,
  riderLift,
  weaponDamage,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  registry: ReturnType<typeof useSpellData>['registry'];
} & Pick<InForce, 'built' | 'limits' | 'attackChipWear' | 'limitWarning'> &
  Pick<AttackRolls, 'rollAttack' | 'attackDamage' | 'weaponTest' | 'extraCritDice' | 'attackCue'> &
  Pick<AttackTurn, 'powerClaims' | 'markAttack' | 'nextAttack' | 'riderLift' | 'weaponDamage'>) {
  return (
    <PlaySection
      charId={doc.id}
      id="attacks"
      title="Attacks"
      summary={plural(sheet.attacks.length, 'attack')}
    >
      {limitWarning("Can't take actions", limits.noActions)}
      {attackCue()}
      <div className={`@container ${openListClass}`}>
        {sheet.attacks.map((a, index) => {
          const before = built.attacks.find((b) =>
            a.weaponId !== undefined ? b.weaponId === a.weaponId : b.label === a.label,
          );
          const lift = attackLift(a, before);
          const drop = attackDrop(a, before);
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: disambiguates duplicate or custom attacks sharing a label
              key={`${a.weaponId ?? a.label}:${index}`}
              className={`min-h-15 ${ROW} py-2 pr-3 pl-4`}
            >
              <div className="min-w-0 flex-1 basis-18">
                {(() => {
                  const info = weaponInfoEntries(registry, a.label, a.properties, doc.rulesVersion);
                  return info !== undefined ? (
                    <FeatureInfoSheet
                      title={a.label}
                      entries={info}
                      trigger={
                        <button
                          type="button"
                          className={`min-h-6 max-w-full text-left text-body-strong ${NAME} ${RULES} underline-offset-4`}
                        >
                          {a.label}
                        </button>
                      }
                    />
                  ) : (
                    <div className={`text-body-strong ${NAME}`}>{a.label}</div>
                  );
                })()}
                <div className={`text-caption text-ink-muted ${NAME}`}>{attackSubtitle(a)}</div>
              </div>
              {/* Drops under the name rather than squeezing it: a versatile
                    weapon with a damage rider carries four chips, which is one
                    more than a narrow phone fits on a line. */}
              <div className={`${ROW_ACTIONS} gap-1.5`}>
                <RollChip
                  expr={`1d20${diceMod(a.toHit.value)}`}
                  display={signed(a.toHit.value)}
                  label={`${a.label} attack`}
                  variant="d20"
                  roller={rollAttack(
                    a.toHit.value,
                    `${a.label} attack`,
                    weaponTest(a),
                    a.label,
                    powerClaims(a),
                  )}
                  wear={attackChipWear}
                  raisedBy={lift.hit ? raisedBy(a.toHit, before?.toHit) : []}
                  loweredBy={drop.hit}
                  onRolled={() => markAttack(a.label)}
                  damageAfter={{
                    expr: a.damage,
                    label: damageLabel(a.label, a.damageType),
                    withAttack: attackDamage(a.label, extraCritDice(a, a.damage)),
                    ask: weaponDamage(
                      a,
                      a.damage,
                      damageLabel(a.label, a.damageType),
                      a.extraDamage,
                    ),
                  }}
                  nextAttack={nextAttack}
                />
                {/* Damage asks first (the damage prompt): the riders roll
                      in there, each type apart, since a target immune to fire
                      still takes the slashing, so they have no chips of their
                      own to roll twice by mistake. An effect's rider raises
                      the chips it rolls with. */}
                <RollChip
                  expr={a.damage}
                  label={damageLabel(a.label, a.damageType)}
                  variant="damage"
                  raisedBy={[...(lift.damage ? lift.damageBy : []), ...riderLift(a, lift.riders)]}
                  loweredBy={drop.damage}
                  withAttack={attackDamage(a.label, extraCritDice(a, a.damage))}
                  damagePrompt={weaponDamage(
                    a,
                    a.damage,
                    damageLabel(a.label, a.damageType),
                    a.extraDamage,
                  )}
                />
                {a.versatileDamage !== undefined && (
                  <RollChip
                    expr={a.versatileDamage}
                    label={`${damageLabel(a.label, a.damageType)} (two-handed)`}
                    variant="damage"
                    raisedBy={[
                      ...(lift.versatile ? lift.damageBy : []),
                      ...riderLift(a, lift.riders),
                    ]}
                    loweredBy={drop.versatile}
                    withAttack={attackDamage(a.label, extraCritDice(a, a.versatileDamage))}
                    damagePrompt={weaponDamage(
                      a,
                      a.versatileDamage,
                      `${damageLabel(a.label, a.damageType)} (two-handed)`,
                      a.extraDamage,
                    )}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </PlaySection>
  );
}
