import { d20Expr } from '@/dice/expr';
import { parseDice } from '@/dice/parse';
import type { D20Test } from '@/engine/conditions';
import { applyEffect } from '@/engine/effectLife';
import { rollEffects } from '@/engine/playRules';
import type { AttackRow, CharacterDoc, DerivedSheet } from '@/engine/types';
import { recklessStart } from '@/features/sheet/namedStarts';
import { RollEffectCue } from '@/features/sheet/RollEffectCue';
import { pricedRollEffects } from '@/features/sheet/rollPrice';
import { randomId } from '@/lib/randomId';
import type { WeaponMode } from '@/lib/weaponModePref';
import { capabilityKey, collectCapabilityCards, weaponCritFrom } from '@/play/combatCapabilities';
import type { DocUpdater } from '@/stores/characterSession';
import { d20Ask, effectLines, noteLines, type TurnExtra, type useIgnoreOnce } from '@/ui/d20Tests';
import type { InForce } from './inForce';

/** The sides of the first die a damage expression adds ("1d8+3" is 8), if it has one. */
function firstDieSides(expr: string): number | undefined {
  try {
    const die = parseDice(expr).terms.find((t) => t.kind === 'dice' && t.sign > 0);
    return die?.kind === 'dice' ? die.sides : undefined;
  } catch {
    return undefined;
  }
}

/** The attack rolls: the d20 test, its crit range, and the damage that goes with it. */
export function attackRolls({
  sheet,
  doc,
  update,
  ignore,
  inPlay,
  hpNow,
  attackEffects,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  update: DocUpdater;
  ignore: ReturnType<typeof useIgnoreOnce>;
} & Pick<InForce, 'inPlay' | 'hpNow' | 'attackEffects'>) {
  // Features whose crit rules live in prose, found as the capability cards
  // find them. Savage Attacks (the 2014 half-orc's): a melee crit with a
  // weapon rolls one of its damage dice once more. Brutal Critical (the 2014
  // barbarian's): one more for each of its cards, at 9th, 13th and 17th level.
  // The Champion's Improved and Superior Critical: weapon attacks crit on 19,
  // then 18 (`weaponCritFrom`, which the Keep in mind card shares).
  const capabilities = new Set(collectCapabilityCards(sheet.features).map((c) => c.key));
  const savage = capabilities.has('savage attacks');
  const brutal = sheet.features.filter((f) => capabilityKey(f.name) === 'brutal critical').length;
  const critFrom = weaponCritFrom(capabilities);
  /**
   * What the roll prompt offers to declare for the turn on this attack:
   * Reckless Attack on a barbarian's first, put in play as the roll lands.
   */
  const turnExtras = (test: D20Test): TurnExtra[] => {
    const start = recklessStart(doc, capabilities.has('reckless attack'), inPlay, test);
    if (start === undefined) return [];
    const declare = () =>
      update(
        (d) => void applyEffect(d.play, start.build(randomId()), hpNow),
        `Declared ${start.name}`,
      );
    return [{ source: start.name, mode: start.mode, cost: start.cost, declare }];
  };
  /**
   * A d20 test in the attack group: the weapon and spell attack chips, with
   * what the effects in play bring to that attack (Bless, Bardic Inspiration)
   * and what may be declared for the turn on it (Reckless Attack).
   * It is marked as the attack `of` (a weapon's or a spell's name) and whether
   * it crit, inside the character's crit range or the spell's own: the damage that goes with it
   * (`attackDamage`) reads that to roll its dice twice.
   */
  const rollAttack =
    (
      modifier: number,
      label: string,
      test: D20Test,
      of: string,
      claims: readonly TurnExtra[] = [],
      weaponMode?: WeaponMode,
      /** A spell's own crit range (Blade of Disaster's 18 to 20). */
      spellCritFrom?: number,
    ) =>
    () =>
      d20Ask(d20Expr(modifier), {
        label,
        effects: attackEffects,
        ignored: ignore.take('attack', attackEffects),
        riders: pricedRollEffects(rollEffects(sheet, test), sheet, doc.play),
        settlesOnNatural: true,
        thisTurn: [...turnExtras(test), ...claims],
        attack: {
          by: doc.id,
          of,
          critFrom: Math.min(
            sheet.critRange?.min ?? 20,
            test.kind === 'attack' && test.attack === 'weapon' ? critFrom : 20,
            spellCritFrom ?? 20,
          ),
          ...(weaponMode === undefined ? {} : { weaponMode }),
        },
      });
  /** Damage that goes with the attack `of`, or with any of this character's attacks. */
  const attackDamage = (of?: string, critDice?: { dice: string; source: string }) => ({
    by: doc.id,
    ...(of === undefined ? {} : { of }),
    ...(critDice === undefined ? {} : { critDice }),
  });
  /**
   * What a weapon row's attack is, as an effect's filter reads it: a melee
   * weapon thrown (`mode`) makes a ranged attack (no 2014 Reckless Attack,
   * no flanking).
   */
  const weaponTest = (a: AttackRow, mode: WeaponMode = '1h'): D20Test => ({
    kind: 'attack',
    attack: 'weapon',
    ...(a.ranged === undefined && mode !== 'thrown'
      ? {}
      : { range: mode === 'thrown' || a.ranged === true ? 'ranged' : 'melee' }),
    ...(a.ability === undefined ? {} : { ability: a.ability }),
  });
  /**
   * The extra crit dice for a carried melee weapon's damage `expr`, of its first
   * die: one for Savage Attacks, and one for each Brutal Critical card. Both
   * want a melee attack, so a thrown one (`mode`) gets none.
   */
  const extraCritDice = (a: AttackRow, expr: string, mode: WeaponMode = '1h') => {
    const count = (savage ? 1 : 0) + brutal;
    if (mode === 'thrown' || a.ranged === true) return undefined;
    if (count === 0 || a.ranged !== false || a.weaponId === undefined) return undefined;
    const sides = firstDieSides(expr);
    const source = [savage ? 'Savage Attacks' : '', brutal > 0 ? 'Brutal Critical' : '']
      .filter((s) => s !== '')
      .join(' and ');
    return sides === undefined ? undefined : { dice: `${count}d${sides}`, source };
  };
  /** The attack rolls' cue: over the attack list, and again over spells with attack rolls. */
  const attackCue = (heading?: string) => (
    <RollEffectCue
      heading={heading}
      lines={effectLines(attackEffects)}
      notes={noteLines(attackEffects)}
      rolls="attack roll"
      ignored={ignore.armed('attack')}
      onIgnore={() => ignore.toggle('attack')}
    />
  );
  return { rollAttack, attackDamage, weaponTest, extraCritDice, attackCue };
}

/** What attackRolls gives the Play tab. */
export type AttackRolls = ReturnType<typeof attackRolls>;
