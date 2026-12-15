import { d20Expr } from '@/dice/expr';
import { attackSubtitle, damageLabel, weaponInfoEntries } from '@/features/sheet/weaponInfo';
import { plural } from '@/lib/describeRemoval';
import { signed } from '@/lib/signed';
import { attackDrop, attackLift, raisedBy } from '@/play/effectsInPlay';
import { FeatureInfoSheet } from '@/ui/FeatureInfoSheet';
import { RollChip } from '@/ui/RollChip';
import { openListClass } from '@/ui/surfaces';
import { PlaySection } from './PlaySection';
import { NAME, ROW, ROW_ACTIONS, RULES } from './styles';
import { usePlay } from './usePlay';

/** The attacks: a row per weapon, with its attack roll and damage chips. */
export function AttacksCard() {
  const {
    sheet,
    doc,
    registry,
    built,
    force: { limits, attackChipWear, limitWarning },
    rolls: { rollAttack, attackDamage, weaponTest, extraCritDice, attackCue },
    turn: { powerClaims, markAttack, attackBatch, nextAttack, riderLift, weaponDamage, weaponChip },
  } = usePlay();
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
              {/* Drops under the name rather than squeezing it on a narrow
                    phone. A weapon with more than one way to attack (two hands,
                    thrown) picks it in the prompts, so it has two chips too. */}
              <div className={`${ROW_ACTIONS} gap-1.5`}>
                <RollChip
                  expr={d20Expr(a.toHit.value)}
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
                  onRolled={() => markAttack(a.label, a)}
                  damageAfter={{
                    expr: a.damage,
                    label: damageLabel(a.label, a.damageType),
                    withAttack: attackDamage(a.label, extraCritDice(a, a.damage)),
                    ask: weaponDamage(a),
                  }}
                  weapon={weaponChip(a)}
                  nextAttack={nextAttack}
                  batch={attackBatch(a)}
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
                  damagePrompt={weaponDamage(a)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </PlaySection>
  );
}
