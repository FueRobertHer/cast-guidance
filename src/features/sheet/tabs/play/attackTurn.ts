import { attacksPerAction } from '@/engine/calc/attacksPerAction';
import { rollEffects } from '@/engine/playRules';
import type {
  AttackRow,
  CharacterDoc,
  DamageRider,
  DerivedSheet,
  PlayState,
  WeaponExtra,
} from '@/engine/types';
import { actionUse } from '@/features/sheet/actionUse';
import { castDiceAt, castPlan } from '@/features/sheet/castPlan';
import {
  type DamageAdd,
  damageAdds,
  damageParts,
  featReaches,
  hitSpell,
  weaponFeats,
} from '@/features/sheet/damageAdds';
import { damageLabel } from '@/features/sheet/weaponInfo';
import { randomId } from '@/lib/randomId';
import type { DocUpdater } from '@/stores/characterSession';
import { characterSessionStore } from '@/stores/characterSession';
import { attackInPlay, type DamageAsk, type DamageExtra, type OwnDamage } from '@/stores/heldRoll';
import { rollOffersStore } from '@/stores/rollOffers';
import type { TurnExtra } from '@/ui/d20Tests';
import type { AttackRolls } from './attackRolls';
import type { Casting } from './casting';
import type { InForce } from './inForce';
import type { Payments } from './payments';

/**
 * What a melee weapon's attack prompt offers to claim for an opportunity
 * attack: the attack takes the reaction, and its damage is on another
 * creature's turn.
 */
const OPPORTUNITY = 'Opportunity attack';

/**
 * The turn's attacks, as the Play tab counts them, and the damage a hit adds:
 * the player's own, the features', the spells' and the feats'.
 */
export function attackTurn({
  sheet,
  doc,
  play,
  update,
  inPlay,
  weaponTest,
  extraCritDice,
  triggerAction,
  paying,
  slotUse,
  usedOf,
  castableSpells,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  play: PlayState;
  update: DocUpdater;
} & Pick<InForce, 'inPlay'> &
  Pick<AttackRolls, 'weaponTest' | 'extraCritDice'> &
  Pick<Payments, 'triggerAction' | 'paying' | 'slotUse' | 'usedOf'> &
  Pick<Casting, 'castableSpells'>) {
  /**
   * The character's play state as it stands now, for what is asked after an
   * update this render has not seen (an attack counted, a coating put on).
   */
  const playNow = (): PlayState => {
    const fresh = characterSessionStore.getState().doc;
    return fresh?.id === doc.id ? fresh.play : play;
  };
  /** Attacks one Attack action gives (Extra Attack), the most any feature gives. */
  const perAction = attacksPerAction(sheet.features);
  /**
   * Weapon attacks the turn's Attack actions give: one action's, and as many
   * again after Action Surge (once a turn, even with two uses).
   */
  /**
   * The action an effect adds that allows one attack (Haste's: "one weapon
   * attack only" in 2014, "one attack only" in 2024), if the character has one.
   */
  const hasteBox = sheet.extraActions.find((x) =>
    /\bone (?:weapon )?attack only\b/i.test(x.note ?? ''),
  );
  /**
   * The attacks the turn's Attack actions give: the action's, unless it went to
   * something else (a spell, a Dash), and as many again after Action Surge (once
   * a turn, even with two uses).
   */
  const mainAttacks = (turn: PlayState['turn']) =>
    perAction *
    ((turn?.action !== true || turn.attackAction === true ? 1 : 0) +
      Math.min(1, turn?.surges ?? 0));
  /**
   * Weapon attacks allowed this turn: the Attack actions', and one more with an
   * action that allows one (Haste's), while it is not spent on something else.
   * Action Surge never doubles that one.
   */
  const attacksAllowed = (p: PlayState) => {
    const hasteFree =
      hasteBox !== undefined &&
      (p.turn?.hasted === true || !(p.turn?.extra ?? []).includes(hasteBox.label));
    return mainAttacks(p.turn) + (hasteFree ? 1 : 0);
  };
  /** The feats that change a weapon's damage (Great Weapon Master, Savage Attacker). */
  const feats = weaponFeats(sheet.features);
  /** Action Surge used: one more action this turn, and with it one more Attack action. */
  const markSurge = (d: CharacterDoc) => {
    const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
    turn.surges = Math.min(1, (turn.surges ?? 0) + 1);
    d.play.turn = turn;
  };
  /**
   * What the attack prompt offers to claim for a weapon's roll alone: a −5 to
   * hit for +10 damage (2014 Great Weapon Master, Sharpshooter), which its
   * damage then adds.
   */
  const powerClaims = (a: AttackRow): TurnExtra[] => [
    ...feats
      .filter((f) => f.kind === 'power' && featReaches(f, a))
      .map((f) => ({
        source: f.source,
        bonus: -5,
        cost: '+10 damage if it hits',
        declare: () => undefined,
        thisRoll: true,
      })),
    // An opportunity attack, with a melee weapon: the reaction, on another's turn.
    ...(a.ranged === true
      ? []
      : [
          {
            source: OPPORTUNITY,
            cost: 'Uses your reaction, not your action, and is no attack of your Attack action',
            declare: () => undefined,
            thisRoll: true,
          },
        ]),
  ];
  /**
   * Is the attack in play this character's opportunity attack (claimed in its
   * prompt), with `of` when given? Its damage is on another creature's turn.
   */
  const opportunityInPlay = (of?: string): boolean => {
    const struck = attackInPlay();
    return (
      struck?.by === doc.id &&
      (of === undefined || struck.of === of) &&
      struck.claimed?.includes(OPPORTUNITY) === true
    );
  };
  /** The once-a-turn extras used on the turn the damage is on: this one's, or another's. */
  const usedOnce = (now: PlayState, off: boolean) =>
    (off ? now.turn?.offOnce : now.turn?.once) ?? [];
  /**
   * A weapon attack made: the first of the turn takes the action as the Attack
   * action, and Extra Attack's later ones only count, so they spend nothing more
   * of the turn. One past what the Attack actions give (or with the action gone
   * to something else) takes the action Haste adds, when it is free.
   */
  const markAttack = (label: string) => {
    // An opportunity attack takes the reaction alone, and starts that turn's once afresh.
    if (opportunityInPlay()) {
      update((d) => {
        const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
        turn.reaction = true;
        turn.offOnce = [];
        d.play.turn = turn;
      }, `Opportunity attack with ${label}`);
      return;
    }
    update(
      (d) => {
        const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
        if (turn.action !== true) {
          turn.action = true;
          turn.attackAction = true;
        }
        const made = turn.attacks ?? 0;
        const extra = turn.extra ?? [];
        if (
          made >= mainAttacks(turn) &&
          hasteBox !== undefined &&
          !extra.includes(hasteBox.label)
        ) {
          turn.extra = [...extra, hasteBox.label];
          turn.hasted = true;
        }
        turn.attacks = made + 1;
        d.play.turn = turn;
      },
      (d) => {
        const made = d.play.turn?.attacks ?? 1;
        const allowed = attacksAllowed(d.play);
        if (d.play.turn?.hasted === true && made === allowed && hasteBox !== undefined)
          return `Attacked with ${label} (${hasteBox.label})`;
        return made > 1 && allowed > 1 && made <= allowed
          ? `Attacked with ${label} (${String(made)} of ${String(allowed)})`
          : `Attacked with ${label}`;
      },
    );
  };
  /** The Attack action's next attack, in words, while Extra Attack leaves one: "Attack 2 of 2". */
  const nextAttack = (): string | undefined => {
    // An opportunity attack is no attack of the Attack action: nothing follows it.
    if (opportunityInPlay()) return undefined;
    const now = playNow();
    const made = now.turn?.attacks ?? 0;
    const allowed = attacksAllowed(now);
    return allowed > 1 && made > 0 && made < allowed
      ? `Attack ${String(made + 1)} of ${String(allowed)}`
      : undefined;
  };
  /**
   * Marks a once-a-turn extra used (Sneak Attack), by its row key: on this turn,
   * or with `off` on the turn of an opportunity attack.
   */
  const markOnce = (d: CharacterDoc, key: string, off = false) => {
    const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
    const list = (off ? turn.offOnce : turn.once) ?? [];
    if (!list.includes(key)) {
      if (off) turn.offOnce = [...list, key];
      else turn.once = [...list, key];
    }
    d.play.turn = turn;
  };
  /** Where a weapon's own extras are kept: its equipment entry, else the attack's name. */
  const weaponKey = (a: AttackRow) => a.weaponId ?? a.label;
  /** Takes the player's extra `id` off the weapon. */
  const dropOwn = (a: AttackRow, id: string, label: string) =>
    update((d) => {
      const all = d.play.weaponExtras ?? {};
      const kept = (all[weaponKey(a)] ?? []).filter((w) => w.id !== id);
      if (kept.length > 0) all[weaponKey(a)] = kept;
      else delete all[weaponKey(a)];
      if (Object.keys(all).length > 0) d.play.weaponExtras = all;
      else delete d.play.weaponExtras;
    }, label);
  /** A damage roll's type is the weapon's when it says none, so it rolls in the weapon's roll. */
  const sameType = (a: AttackRow, type: string | undefined) =>
    type === undefined || type === a.damageType;
  /** What the player put on the weapon, as the damage prompt offers it: on, and removable. */
  const ownExtra = (a: AttackRow, w: WeaponExtra): DamageExtra => ({
    key: `own:${w.id}`,
    dice: w.dice,
    source: w.source,
    damageType: w.damageType,
    label: w.damageType === undefined ? `${w.source} damage` : `${w.source} ${w.damageType} damage`,
    kind: 'own',
    folds: sameType(a, w.damageType),
    tag: w.once === true ? 'next hit' : 'every hit',
    note: w.note,
    ...(w.noCrit === true ? { noCrit: true } : {}),
    // A coating is gone once the hit it was for lands.
    ...(w.once === true
      ? {
          pay: () => {
            dropOwn(a, w.id, `Used ${w.source}`);
            return true;
          },
        }
      : {}),
    remove: () => dropOwn(a, w.id, `Took ${w.source} off ${a.label}`),
  });
  /** Puts what the player typed on the weapon, and offers it. */
  const keepOwn = (a: AttackRow, own: OwnDamage): DamageExtra => {
    const w: WeaponExtra = {
      id: randomId(),
      source: own.source,
      dice: own.dice,
      ...(own.damageType === undefined ? {} : { damageType: own.damageType }),
      ...(own.once ? { once: true as const } : {}),
      ...(own.crit ? {} : { noCrit: true as const }),
      ...(own.note === undefined ? {} : { note: own.note }),
    };
    update((d) => {
      const all = d.play.weaponExtras ?? {};
      all[weaponKey(a)] = [...(all[weaponKey(a)] ?? []), w];
      d.play.weaponExtras = all;
    }, `Put ${own.source} on ${a.label}`);
    return ownExtra(a, w);
  };
  /**
   * What the character may add, as the damage prompt offers it: off, priced as
   * its Use is. A damage action spends its uses and marks a once-a-turn one;
   * one paid with a slot brings its tiles; Bardic Inspiration spends the effect.
   */
  /** An add's extras: itself, and with it what it adds against some creatures (Divine Smite's d8). */
  const addExtras = (
    add: DamageAdd,
    usedThisTurn: readonly string[],
    off = false,
  ): DamageExtra[] => {
    const own = addExtra(add, usedThisTurn, off);
    const { against } = add;
    return against === undefined ? [own] : [own, againstExtra(own, against)];
  };
  /** Dice an extra adds against some creatures, which roll only with it: the player says. */
  const againstExtra = (of: DamageExtra, against: { dice: string; who: string }): DamageExtra => ({
    key: `${of.key}:against`,
    dice: against.dice,
    source: `${of.source} vs ${against.who}`,
    damageType: of.damageType,
    label: `${of.source} damage vs ${against.who}`,
    kind: 'add',
    tag: 'if it is one',
    needs: of.key,
  });
  const addExtra = (add: DamageAdd, usedThisTurn: readonly string[], off = false): DamageExtra => {
    const base = {
      key: `add:${add.key}`,
      dice: add.dice ?? '',
      source: add.source,
      label: add.source,
      kind: 'add' as const,
      note: add.note,
      usedThisTurn: add.oncePerTurn && usedThisTurn.includes(add.key),
    };
    const { action, effectId } = add;
    if (add.kind === 'effect' && effectId !== undefined) {
      return {
        ...base,
        // Its die is the weapon's damage, so it rolls in the weapon's roll.
        folds: true,
        tag: 'once',
        pay: () => {
          rollOffersStore.getState().spend?.(effectId, true);
          return true;
        },
      };
    }
    if (action === undefined) return { ...base, tag: 'add' };
    const use = actionUse(action, sheet.resources, usedOf, paying);
    if (add.kind === 'slot' && use.slot !== undefined) {
      const cost = use.slot;
      return {
        ...base,
        tag: 'slot',
        slot: () => slotUse(action.label, action.economy, use.spends, cost, add.key),
      };
    }
    const paid = !use.noButton && !use.disabled;
    return {
      ...base,
      tag: add.oncePerTurn ? 'once a turn' : use.disabled ? 'none left' : paid ? 'paid' : 'add',
      // The dice still roll; only a use it can pay for is spent, as its chip does.
      pay: () => {
        if (paid) {
          triggerAction(action.economy, use.spends, action.label, use.regains, (d) => {
            if (add.oncePerTurn) markOnce(d, add.key, off);
          });
        } else if (add.oncePerTurn)
          update((d) => markOnce(d, add.key, off), `Used ${action.label}`);
        return true;
      },
    };
  };
  /**
   * What a smite cast as the hit lands would go past this turn: the bonus action
   * it takes, used already, and (2024) the one spell slot a turn, expended.
   */
  const castWarning = (now: PlayState): string =>
    [
      now.turn?.bonus === true ? 'It takes your bonus action, which is used this turn' : '',
      doc.rulesVersion === '2024' && now.turn?.slotSpell === true
        ? 'A spell slot was expended on a spell this turn already'
        : '',
    ]
      .filter((w) => w !== '')
      .join('. ');
  /** Marks the spell concentrated on as having dealt its next hit's damage (a 2014 smite). */
  const markSpent = (name: string) =>
    update((d) => {
      const focus = d.play.concentratingOn;
      if (focus !== undefined && focus.label.toLowerCase() === name.toLowerCase())
        d.play.concentratingOn = { ...focus, spent: true };
    }, `Used ${name}`);
  /**
   * The spells that add damage to a hit with `a`, as the damage prompt offers
   * them (`hitSpell`). One cast as the hit lands (a 2024 smite) brings its ways
   * to cast as tiles, and Roll casts it: the slot, the bonus action, and
   * concentration where it needs it. One the character concentrates on adds
   * its dice at the level it was cast: on to start when it runs on them or on
   * the target they marked (Hex), else theirs to put on; a 2014 smite's is for
   * the next hit alone. One whose damage an effect in play already rolls (a
   * rider of its name) is left to that.
   */
  const spellExtras = (
    a: AttackRow,
    now: PlayState,
    riders: readonly DamageRider[],
    off = false,
  ): DamageExtra[] => {
    const focus = now.concentratingOn;
    const rolled = new Set([
      ...riders.flatMap((r) => (r.label === undefined ? [] : [r.label.toLowerCase()])),
      ...inPlay.map((e) => e.name.toLowerCase()),
    ]);
    const seen = new Set<string>();
    const out: DamageExtra[] = [];
    for (const c of castableSpells()) {
      const name = c.info.name;
      const lower = name.toLowerCase();
      if (seen.has(lower) || rolled.has(lower)) continue;
      const running = focus !== undefined && focus.label.toLowerCase() === lower;
      const spell = hitSpell(c.entity, running);
      if (spell === undefined) continue;
      if (spell.need === 'melee' && a.ranged === true) continue;
      if (spell.need === 'ranged' && a.ranged !== true) continue;
      seen.add(lower);
      const type = spell.damageType;
      const label = `${name}${type === undefined ? '' : ` ${type}`} damage`;
      const key = `spell:${lower}`;
      let extra: DamageExtra;
      if (spell.how === 'cast') {
        extra = {
          key,
          dice: spell.dice,
          source: name,
          damageType: type,
          label,
          kind: 'add',
          tag: 'spell',
          diceLabel: label,
          slot: () => castPlan(c),
          // A bonus action is the character's own turn's: an opportunity attack has none.
          ...(off
            ? { note: 'It takes a bonus action, which is only yours on your own turn' }
            : castWarning(now) === ''
              ? {}
              : { note: castWarning(now) }),
        };
      } else {
        const spent = !spell.every && focus?.spent === true;
        extra = {
          key,
          dice: castDiceAt(c, focus?.level ?? c.level, label)?.expr ?? spell.dice,
          source: name,
          damageType: type,
          label,
          kind: spell.on ? 'rider' : 'add',
          tag: spell.every ? 'concentrating' : spent ? 'dealt already' : 'next hit',
          note: spell.note,
          ...(spent ? { on: false } : {}),
          ...(spell.every
            ? {}
            : {
                pay: () => {
                  markSpent(name);
                  return true;
                },
              }),
        };
      }
      out.push(extra);
      if (spell.against !== undefined) out.push(againstExtra(extra, spell.against));
    }
    return out;
  };
  /**
   * What the character's feats add to a hit with `a`: the +10 a −5 claim on
   * its attack bought (on; offered off when no attack of it is in play), the
   * Proficiency Bonus with a Heavy weapon in the turn's Attack actions (on
   * while attacks are left, else off), and Savage Attacker's weapon dice twice
   * (on while unused this turn). Flat damage never doubles on a crit.
   */
  const featExtras = (a: AttackRow, now: PlayState): DamageExtra[] => {
    const attack = attackInPlay();
    const ofThis = attack !== undefined && attack.by === doc.id && attack.of === a.label;
    const off = opportunityInPlay(a.label);
    const used = usedOnce(now, off);
    const out: DamageExtra[] = [];
    for (const f of feats) {
      if (!featReaches(f, a)) continue;
      const key = `feat:${f.source.toLowerCase()}`;
      if (f.kind === 'power') {
        const claimed = ofThis && attack.claimed?.includes(f.source) === true;
        if (ofThis && !claimed) continue;
        out.push({
          key,
          dice: '10',
          source: f.source,
          label: f.source,
          kind: claimed ? 'rider' : 'add',
          folds: true,
          noCrit: true,
          tag: claimed ? 'claimed' : 'if claimed',
          ...(claimed ? {} : { note: 'Only if you took the −5 to hit' }),
        });
      } else if (f.kind === 'heavyMastery') {
        // Only in the Attack action on the character's turn: no opportunity attack's.
        const within = !off && (now.turn?.attacks ?? 0) <= attacksAllowed(now);
        out.push({
          key,
          dice: String(sheet.profBonus.value),
          source: f.source,
          label: f.source,
          kind: within ? 'rider' : 'add',
          folds: true,
          noCrit: true,
          tag: 'heavy weapon',
          ...(within ? {} : { note: 'Only as part of the Attack action on your turn' }),
        });
      } else if (f.after !== true) {
        const spent = used.includes(key);
        out.push({
          key,
          dice: '',
          source: f.source,
          label: f.source,
          kind: 'add',
          best: true,
          on: !spent,
          usedThisTurn: spent,
          tag: 'once a turn',
          note: 'Rolls the weapon’s dice twice and keeps the higher',
          pay: () => {
            update((d) => markOnce(d, key, off), `Used ${f.source}`);
            return true;
          },
        });
      }
    }
    return out;
  };
  /** The effects in play whose riders (Enlarge's d4) roll with a weapon's damage chip. */
  const riderLift = (a: AttackRow, raised: readonly boolean[]) => [
    ...new Set(
      a.extraDamage.flatMap((x, i) => (raised[i] === true ? [x.label ?? 'an effect in play'] : [])),
    ),
  ];
  /**
   * A weapon's damage as the damage prompt asks it: its dice and what is in
   * them, twice on a crit of this attack, its riders (on), what the player put
   * on it (on), and what the character may add (off). Built as the chip is
   * tapped, from what is left then.
   */
  const weaponDamage =
    (a: AttackRow, expr: string, label: string, riders: readonly DamageRider[]) =>
    (): DamageAsk => {
      const attack = attackInPlay();
      const crit = attack?.crit === true && attack.by === doc.id && attack.of === a.label;
      const now = playNow();
      // The damage of an opportunity attack is on another creature's turn, whose once is its own.
      const off = opportunityInPlay(a.label);
      const used = usedOnce(now, off);
      const offers = rollEffects(sheet, weaponTest(a)).offers;
      const extras: DamageExtra[] = [
        ...riders.map(
          (x, i): DamageExtra => ({
            key: `rider:${String(i)}`,
            dice: x.dice,
            source: x.label ?? a.label,
            damageType: x.damageType,
            label: damageLabel(a.label, x.damageType),
            kind: 'rider',
            folds: sameType(a, x.damageType),
            tag: 'rolls in',
          }),
        ),
        ...(now.weaponExtras?.[weaponKey(a)] ?? []).map((w) => ownExtra(a, w)),
        ...damageAdds(sheet, a, offers).flatMap((add) => addExtras(add, used, off)),
        ...spellExtras(a, now, riders, off),
        ...featExtras(a, now),
      ];
      const critDice = extraCritDice(a, expr);
      // 2014 Savage Attacker: a reroll the result offers once the damage shows, once a turn.
      const savage = feats.find(
        (f) => f.kind === 'savage' && f.after === true && featReaches(f, a),
      );
      const savageKey = savage === undefined ? '' : `feat:${savage.source.toLowerCase()}`;
      return {
        kind: 'damage',
        label,
        expr,
        damageType: a.damageType,
        parts: damageParts(a, expr, sheet.abilities),
        crit,
        ...(critDice === undefined ? {} : { critDice }),
        extras,
        addOwn: (own) => keepOwn(a, own),
        keeps: true,
        // Offered once used too, said so: the sheet cannot see whose turn it is.
        ...(savage === undefined
          ? {}
          : {
              reroll: {
                source: savage.source,
                used: used.includes(savageKey),
                pay: () => update((d) => markOnce(d, savageKey, off), `Used ${savage.source}`),
              },
            }),
      };
    };
  return {
    attacksAllowed,
    markSurge,
    powerClaims,
    opportunityInPlay,
    markAttack,
    nextAttack,
    markOnce,
    riderLift,
    weaponDamage,
  };
}

/** What attackTurn gives the Play tab. */
export type AttackTurn = ReturnType<typeof attackTurn>;
