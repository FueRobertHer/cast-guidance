import { parseDice } from '@/dice/parse';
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
  actionKey,
  type DamageAdd,
  damageAdds,
  damageParts,
  featReaches,
  hitSpell,
  isWeaponDamageRider,
  qualifiesForAction,
  weaponFeats,
} from '@/features/sheet/damageAdds';
import { damageLabel } from '@/features/sheet/weaponInfo';
import { quickRollFrom } from '@/lib/quickRoll';
import { randomId } from '@/lib/randomId';
import { noteWeaponMode, startingWeaponMode, type WeaponMode } from '@/lib/weaponModePref';
import { flurryStrikeCount } from '@/play/spellAttacks';
import { advanceVolley, attackVolleyStore, startVolley } from '@/stores/attackVolley';
import type { DocUpdater } from '@/stores/characterSession';
import { characterSessionStore } from '@/stores/characterSession';
import {
  attackInPlay,
  type DamageAsk,
  type DamageExtra,
  type NextAttack,
  type OwnDamage,
  type RollBatch,
  rollFrom,
  type WeaponModeOption,
} from '@/stores/heldRoll';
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
 * What a weapon's attack prompt offers to claim for an attack in the off hand
 * (two-weapon fighting): the bonus action, or with a mastered Nick weapon part
 * of the Attack action; its damage leaves a positive ability modifier out.
 */
const OFF_HAND = 'Off-hand';

/**
 * A feature's name as the off-hand rules look it up: without the pick's
 * heading before it (a class's "Fighting Style:", or whatever a homebrew
 * class names its list) or a "(...)" after it, so a converted file's
 * "Fighting Style: Two-Weapon Fighting (College of Swords)" and "Dual Wielder
 * (Strength)" read as the book's names do.
 */
function featureKey(name: string): string {
  return name
    .replace(/^[^:]*:\s*/, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim()
    .toLowerCase();
}

/** How a mode reads after a weapon's name in a roll's label: "Spear (thrown) attack". */
function modeWords(mode: WeaponMode, offHand: boolean): string {
  const words = [
    mode === '2h' ? 'two-handed' : mode === 'thrown' ? 'thrown' : '',
    offHand ? 'off hand' : '',
  ]
    .filter((w) => w !== '')
    .join(', ');
  return words === '' ? '' : ` (${words})`;
}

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
  rollAttack,
  attackDamage,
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
  Pick<AttackRolls, 'weaponTest' | 'extraCritDice' | 'rollAttack' | 'attackDamage'> &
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
  /** The character's features by the names the off-hand rules read (`featureKey`). */
  const featureKeys = new Set(sheet.features.map((f) => featureKey(f.name)));
  const is2024 = doc.rulesVersion === '2024';
  /**
   * Whether `a` can attack in the off hand in `mode` (never two-handed): 2014,
   * a light melee weapon; 2024, any light weapon (a hand crossbow too); and with
   * Dual Wielder, any melee weapon that is not two-handed.
   */
  const offHandIn = (a: AttackRow, mode: WeaponMode): boolean => {
    if (a.offHand === undefined || mode === '2h') return false;
    const melee = a.ranged !== true;
    const light = a.properties.includes('light');
    return (light && (melee || is2024)) || (featureKeys.has('dual wielder') && melee);
  };
  /**
   * The off hand keeps a positive ability modifier with Two-Weapon Fighting,
   * or the 2024 Crossbow Expert with a light crossbow (a hand crossbow).
   */
  const offHandKeepsMod = (a: AttackRow): boolean =>
    featureKeys.has('two-weapon fighting') ||
    (is2024 &&
      featureKeys.has('crossbow expert') &&
      a.ranged === true &&
      a.properties.includes('light') &&
      /\bcrossbow\b/i.test(a.label));
  /** A 2024 weapon whose Nick mastery the character has: its off-hand attack is part of the Attack action. */
  const nicks = (a: AttackRow): boolean => is2024 && a.properties.includes('mastery: nick');
  /** The ways `a` attacks, in the order its mode control offers them. */
  const modesOf = (a: AttackRow): WeaponMode[] => [
    '1h',
    ...(a.twoHanded === undefined ? [] : (['2h'] as const)),
    ...(a.thrown === undefined ? [] : (['thrown'] as const)),
  ];
  /**
   * The segments of `a`'s mode control, none for a weapon with one way:
   * "One-handed · 1d8 | Two-handed · 1d10", "Melee | Thrown · 20/60 ft.", and
   * for one with all three the short "1H · 1d6 | 2H · 1d8 | Thrown · 20/60",
   * which fits a 320px prompt.
   */
  const modeOptions = (a: AttackRow): WeaponModeOption[] => {
    const modes = modesOf(a);
    if (modes.length < 2) return [];
    const all = modes.length === 3;
    const dice = a.versatileDice;
    const range = all ? a.range?.replace(/\s*ft\.$/, '') : a.range;
    return modes.map((value): WeaponModeOption => {
      if (value === 'thrown') {
        const label = range === undefined ? 'Thrown' : `Thrown · ${range}`;
        return { value, label };
      }
      if (dice === undefined) return { value, label: 'Melee' };
      const die = value === '2h' ? dice.twoHanded : dice.oneHanded;
      const word = value === '2h' ? 'two-handed' : 'one-handed';
      return all
        ? {
            value,
            label: `${value.toUpperCase()} · ${die}`,
            name: `${value.toUpperCase()} · ${die} (${word})`,
          }
        : { value, label: `${word.charAt(0).toUpperCase()}${word.slice(1)} · ${die}` };
    });
  };
  /**
   * The damage `a` deals in `mode`, in the off hand or not: which of the row's
   * ways, and whether a positive ability modifier is left out.
   */
  const damageWay = (a: AttackRow, mode: WeaponMode, offHand: boolean) => {
    const off = a.offHand;
    if (offHand && off !== undefined && offHandIn(a, mode)) {
      const way = mode === 'thrown' && off.thrown !== undefined ? off.thrown : off.oneHanded;
      return offHandKeepsMod(a)
        ? { ...way.withAbility, noAbility: false }
        : { ...way, noAbility: true };
    }
    const own = mode === '2h' ? a.twoHanded : mode === 'thrown' ? a.thrown : undefined;
    return {
      ...(own ?? { damage: a.damage, damageFrom: a.damageFrom, damageAgainst: a.damageAgainst }),
      noAbility: false,
    };
  };
  /** Where a weapon's own extras and remembered mode are kept: its equipment entry, else the attack's name. */
  const weaponKey = (a: AttackRow) => a.weaponId ?? a.label;
  /**
   * What the attack prompt offers to claim for a weapon's roll alone: a −5 to
   * hit for +10 damage (2014 Great Weapon Master, Sharpshooter), which its
   * damage then adds; an opportunity attack with a melee weapon in hand (not
   * thrown); and an attack in the off hand where `a` can make one in `mode`.
   * The last two are how the attack is made, so they are context pills, and
   * each takes the other back.
   */
  const powerClaims = (a: AttackRow, mode: WeaponMode = '1h'): TurnExtra[] => [
    ...feats
      .filter((f) => f.kind === 'power' && featReaches(f, a, mode))
      .map((f) => ({
        source: f.source,
        bonus: -5,
        cost: '+10 damage if it hits',
        declare: () => undefined,
        thisRoll: true,
      })),
    // An opportunity attack, with a melee weapon: the reaction, on another's turn.
    ...(a.ranged === true || mode === 'thrown'
      ? []
      : [
          {
            source: OPPORTUNITY,
            cost: 'Uses your reaction, not your action, and is no attack of your Attack action',
            declare: () => undefined,
            thisRoll: true,
            variant: 'context' as const,
            icon: 'zap' as const,
            excludes: [OFF_HAND],
          },
        ]),
    ...(offHandIn(a, mode) ? [offHandClaim(a)] : []),
  ];
  /** The Off-hand claim for `a`: what it takes, said by Roll once claimed. */
  const offHandClaim = (a: AttackRow): TurnExtra => {
    const nick = nicks(a);
    const bonusUsed = playNow().turn?.bonus === true;
    const cost = [
      nick
        ? 'Nick makes it part of your Attack action, not your bonus action'
        : bonusUsed
          ? 'Takes your bonus action, which is used this turn already'
          : 'Takes your bonus action',
      offHandKeepsMod(a) ? '' : 'its damage leaves out a positive ability modifier',
    ]
      .filter((w) => w !== '')
      .join(', and ');
    return {
      source: OFF_HAND,
      cost,
      declare: () => undefined,
      thisRoll: true,
      variant: 'context',
      icon: 'swords',
      tag: nick ? 'Nick' : 'bonus action',
      excludes: [OPPORTUNITY],
      offHand: true,
    };
  };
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
   * Is the attack in play this character's off-hand attack (claimed in its
   * prompt), with `of` when given?
   */
  const offHandInPlay = (of?: string): boolean => {
    const struck = attackInPlay();
    return (
      struck?.by === doc.id && (of === undefined || struck.of === of) && struck.offHand === true
    );
  };
  /** The row of the attack in play, when it is this character's. */
  const rowInPlay = (): AttackRow | undefined => {
    const struck = attackInPlay();
    return struck?.by === doc.id ? sheet.attacks.find((a) => a.label === struck.of) : undefined;
  };
  /**
   * A weapon attack made: the first of the turn takes the action as the Attack
   * action, and Extra Attack's later ones only count, so they spend nothing more
   * of the turn. One past what the Attack actions give (or with the action gone
   * to something else) takes the action Haste adds, when it is free. One in the
   * off hand takes the bonus action and is no attack of the Attack action;
   * with a mastered Nick weapon it is part of the Attack action and spends
   * nothing. The way `a` attacked is kept for it, when the setting says.
   */
  const markAttack = (label: string, a?: AttackRow) => {
    const struck = attackInPlay();
    if (a !== undefined && struck?.by === doc.id && struck.of === label) {
      noteWeaponMode(doc.id, weaponKey(a), struck.weaponMode ?? '1h');
    }
    if (offHandInPlay(label)) {
      const row = a ?? rowInPlay();
      const nick = row !== undefined && nicks(row);
      update(
        (d) => {
          const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
          if (nick) {
            // Part of the Attack action: the action is taken, no attack of it counted.
            if (turn.action !== true) {
              turn.action = true;
              turn.attackAction = true;
            }
          } else turn.bonus = true;
          d.play.turn = turn;
        },
        nick ? `Off-hand attack with ${label} (Nick)` : `Off-hand attack with ${label}`,
      );
      return;
    }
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
  /**
   * `count` attacks of the Attack action made at once with `label` (rolled
   * all at once): the action taken as the Attack action, the attacks counted,
   * and one line in the history. Never Haste's attack: a batch holds only
   * what the Attack action has left (`attackBatch`).
   */
  const markAttackBatch = (label: string, count: number, a?: AttackRow) => {
    const struck = attackInPlay();
    if (a !== undefined && struck?.by === doc.id && struck.of === label) {
      noteWeaponMode(doc.id, weaponKey(a), struck.weaponMode ?? '1h');
    }
    update(
      (d) => {
        const turn = d.play.turn ?? { action: false, bonus: false, reaction: false };
        if (turn.action !== true) {
          turn.action = true;
          turn.attackAction = true;
        }
        turn.attacks = (turn.attacks ?? 0) + count;
        d.play.turn = turn;
      },
      `Attacked with ${label} (${String(count)} attacks)`,
    );
  };
  /**
   * The attacks with `a` that may be rolled all at once: what the turn's
   * Attack actions have left, read as the prompt opens (Haste's one attack is
   * its own action, never in it). One or none left, and there is no batch.
   */
  const attackBatch = (a: AttackRow): RollBatch => ({
    max: () => {
      const turn = playNow().turn;
      return Math.max(0, mainAttacks(turn) - (turn?.attacks ?? 0));
    },
    unit: 'attack',
    onBatchLanded: (count) => markAttackBatch(a.label, count, a),
  });
  /** The Attack action's next attack, in words, while Extra Attack leaves one: "Attack 2 of 2". */
  const nextAttack = (): string | undefined => {
    // An opportunity attack is no attack of the Attack action: nothing follows it.
    if (opportunityInPlay()) return undefined;
    // Nor is a bonus action's attack in the off hand; a Nick one is, and the action goes on.
    const row = rowInPlay();
    if (offHandInPlay() && (row === undefined || !nicks(row))) return undefined;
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
    per: w.once === true ? 'first' : 'hit',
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
    per: of.per,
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
      // Added once to a batch's hits: the player's to add, paid once.
      per: 'turn' as const,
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
    mode: WeaponMode = '1h',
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
      // A 2014 smite wants a melee weapon attack, which a thrown weapon's is not;
      // a 2024 one a melee weapon, which a thrown one still is.
      if (spell.need === 'meleeAttack' && (a.ranged === true || mode === 'thrown')) continue;
      if (spell.need === 'meleeWeapon' && a.ranged === true) continue;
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
          per: spell.every ? 'hit' : 'first',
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
  const featExtras = (a: AttackRow, now: PlayState, mode: WeaponMode = '1h'): DamageExtra[] => {
    const attack = attackInPlay();
    const ofThis = attack !== undefined && attack.by === doc.id && attack.of === a.label;
    const off = opportunityInPlay(a.label);
    const used = usedOnce(now, off);
    const out: DamageExtra[] = [];
    for (const f of feats) {
      if (!featReaches(f, a, mode)) continue;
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
  /** Has `a` more than one way to attack, or an off hand in any: its prompts offer the choice. */
  const hasChoice = (a: AttackRow) =>
    modesOf(a).length > 1 || modesOf(a).some((m) => offHandIn(a, m));
  /** Keeps the mode `a` was picked in, while "Remember weapon mode" is on. */
  const picked = (a: AttackRow) => (mode: WeaponMode) => noteWeaponMode(doc.id, weaponKey(a), mode);
  /**
   * `a`'s damage in `mode`, in the off hand or not, as the damage prompt asks
   * it: its dice and what is in them, twice on a crit of this attack, the
   * crit's extra dice (none thrown), its riders (on), what the player put on
   * it (on), and what the character may add (off), each only where it
   * reaches that way. A weapon with a choice brings it, and the prompt
   * rebuilds from here as it changes. Built as it is asked, from what is left then.
   */
  const damageAsk = (a: AttackRow, mode: WeaponMode, offHand: boolean): DamageAsk => {
    const offHandNow = offHand && offHandIn(a, mode);
    const way = damageWay(a, mode, offHandNow);
    const expr = way.damage;
    const riders = a.extraDamage;
    const attack = attackInPlay();
    const crit = attack?.crit === true && attack.by === doc.id && attack.of === a.label;
    const now = playNow();
    // The damage of an opportunity attack is on another creature's turn, whose once is its own.
    const off = opportunityInPlay(a.label);
    const used = usedOnce(now, off);
    const offers = rollEffects(sheet, weaponTest(a, mode)).offers;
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
      ...damageAdds(sheet, a, offers, mode).flatMap((add) => addExtras(add, used, off)),
      ...spellExtras(a, now, riders, off, mode),
      ...featExtras(a, now, mode),
    ];
    const critDice = extraCritDice(a, expr, mode);
    // 2014 Savage Attacker: a reroll the result offers once the damage shows, once a turn.
    const savage = feats.find(
      (f) => f.kind === 'savage' && f.after === true && featReaches(f, a, mode),
    );
    const savageKey = savage === undefined ? '' : `feat:${savage.source.toLowerCase()}`;
    return {
      kind: 'damage',
      label: `${damageLabel(a.label, a.damageType)}${modeWords(mode, offHandNow)}`,
      expr,
      damageType: a.damageType,
      parts: damageParts(
        a,
        expr,
        sheet.abilities,
        mode === '1h' && !offHandNow
          ? undefined
          : { damageFrom: way.damageFrom, noAbility: way.noAbility },
      ),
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
      ...(hasChoice(a)
        ? {
            weapon: {
              options: modeOptions(a),
              mode,
              offHand: offHandNow,
              offHandIn: (m: WeaponMode) => offHandIn(a, m),
              offHandTag: nicks(a) ? 'Nick' : 'bonus action',
              build: (m: WeaponMode, o: boolean) => damageAsk(a, m, o),
              picked: picked(a),
            },
          }
        : {}),
    };
  };
  /**
   * A weapon's damage chip's prompt: as the attack of it in play was made
   * (its mode, its off hand), else as a fresh tap starts (one-handed, or the
   * mode remembered for it).
   */
  const weaponDamage = (a: AttackRow) => (): DamageAsk => {
    const struck = attackInPlay();
    const ofThis = struck?.by === doc.id && struck.of === a.label;
    const modes = modesOf(a);
    const mode =
      ofThis && struck.weaponMode !== undefined && modes.includes(struck.weaponMode)
        ? struck.weaponMode
        : startingWeaponMode(doc.id, weaponKey(a), modes);
    return damageAsk(a, mode, ofThis && struck.offHand === true);
  };
  /**
   * A weapon-damage rider tapped on the Actions card (Sneak Attack, Divine
   * Strike): opens the damage prompt for a selectable qualifying weapon with
   * this rider pre-checked, starting on the weapon in play if it qualifies,
   * plus a standalone option to roll the rider dice on their own. Returns
   * undefined when the action is not a weapon rider or no weapon qualifies.
   */
  const riderDamage = (
    action: DerivedSheet['actions'][number],
    standalone: () => DamageAsk,
  ): (() => DamageAsk) | undefined => {
    if (!isWeaponDamageRider(action, sheet.features)) return undefined;
    const rollableExpr = (expr: string) => {
      try {
        parseDice(expr);
        return true;
      } catch {
        return false;
      }
    };
    const qualifying = sheet.attacks.flatMap((a, index) => {
      const modes = modesOf(a).filter(
        (m) =>
          qualifiesForAction(action, sheet.features, a, m) &&
          rollableExpr(damageWay(a, m, false).damage),
      );
      return modes.length > 0 ? [{ attack: a, modes, value: `weapon:${String(index)}` }] : [];
    });
    if (qualifying.length === 0) return undefined;
    const riderKey = `add:${actionKey(action)}`;
    const options = [
      ...qualifying.map((q) => ({ value: q.value, label: q.attack.label })),
      { value: 'only', label: `${action.label} only` },
    ];
    const build = (pickedValue: string): DamageAsk => {
      const picker = {
        label: `Weapon for ${action.label}`,
        options,
        value: pickedValue,
        build,
      };
      if (pickedValue === 'only') return { ...standalone(), picker };
      const chosen = qualifying.find((q) => q.value === pickedValue) ?? qualifying[0];
      if (chosen === undefined) return { ...standalone(), picker };
      const a = chosen.attack;
      const struck = attackInPlay();
      const modeFits = struck?.weaponMode === undefined || chosen.modes.includes(struck.weaponMode);
      const ofThis = struck?.by === doc.id && struck.of === a.label && modeFits;
      const preferred =
        ofThis && struck.weaponMode !== undefined
          ? struck.weaponMode
          : startingWeaponMode(doc.id, weaponKey(a), chosen.modes);
      const mode = chosen.modes.includes(preferred) ? preferred : (chosen.modes[0] ?? '1h');
      const narrowWeapon = (ask: DamageAsk): DamageAsk => {
        if (ask.weapon === undefined) return ask;
        const inner = ask.weapon;
        return {
          ...ask,
          weapon: {
            ...inner,
            options: inner.options.filter((o) => chosen.modes.includes(o.value)),
            build: (m, o) => narrowWeapon(inner.build(m, o)),
          },
        };
      };
      const base = narrowWeapon(damageAsk(a, mode, ofThis && struck.offHand === true));
      return {
        ...base,
        extras: base.extras.map((x) => (x.key === riderKey ? { ...x, on: true } : x)),
        picker,
      };
    };
    return () => {
      const struck = attackInPlay();
      if (struck?.by === doc.id && struck.of !== undefined) {
        const matching = qualifying.find(
          (q) =>
            q.attack.label === struck.of &&
            (struck.weaponMode === undefined || q.modes.includes(struck.weaponMode)),
        );
        // When an attack in play does not qualify (e.g. a non-finesse melee,
        // thrown weapon for a melee-only rider, or spell attack), start on
        // standalone instead of mismatching a different weapon or mode.
        return build(matching?.value ?? 'only');
      }
      return build(qualifying[0]?.value ?? 'only');
    };
  };
  /**
   * The attack chip's ways to attack, for a weapon with a choice (`RollChip`'s
   * `weapon`): the segments, the mode a fresh tap starts on, and the roll in
   * each mode with Off-hand claimed or not: its label, what reaches it (a
   * thrown weapon's ranged attack), and the damage a hit offers. Its `of`
   * stays the weapon's name, which its damage matches.
   */
  const weaponChip = (a: AttackRow) => {
    if (!hasChoice(a)) return undefined;
    const modes = modesOf(a);
    return {
      options: modeOptions(a),
      start: () => startingWeaponMode(doc.id, weaponKey(a), modes),
      at: (mode: WeaponMode, offHand: boolean) => {
        const offHandNow = offHand && offHandIn(a, mode);
        const expr = damageWay(a, mode, offHandNow).damage;
        return {
          roller: rollAttack(
            a.toHit.value,
            `${a.label}${modeWords(mode, offHandNow)} attack`,
            weaponTest(a, mode),
            a.label,
            powerClaims(a, mode),
            mode,
          ),
          damageAfter: {
            expr,
            label: `${damageLabel(a.label, a.damageType)}${modeWords(mode, offHandNow)}`,
            withAttack: attackDamage(a.label, extraCritDice(a, expr, mode)),
            ask: () => damageAsk(a, mode, offHandNow),
          },
        };
      },
      picked: picked(a),
    };
  };
  /** The Unarmed Strike Flurry of Blows makes its strikes with. */
  const unarmed = sheet.attacks.find((a) => a.label.trim().toLowerCase() === 'unarmed strike');
  /** Flurry of Blows' strikes in flight from the action row `rowKey` (`attackVolley`). */
  const flurryKey = (rowKey: string) => `${doc.id}|flurry|${rowKey}`;
  /**
   * One Unarmed Strike of a Flurry of Blows, the `n`th of `total`: no claim of
   * an opportunity attack or the off hand, and no attack of the Attack action,
   * so it never marks one. `landed` is what its landing does; a hit offers
   * the strike's damage, and each result the strike after it.
   */
  const openStrike = (
    from: HTMLElement | null,
    rowKey: string,
    n: number,
    total: number,
    landed: () => void,
    note?: string,
    promptOnly = false,
    batchLanded?: (count: number) => void,
  ) => {
    const a = unarmed;
    if (a === undefined) return;
    const roller = rollAttack(
      a.toHit.value,
      `${a.label} attack, Flurry of Blows ${String(n)} of ${String(total)}`,
      weaponTest(a),
      a.label,
    );
    const ask = note === undefined ? roller : () => ({ ...roller(), note });
    // The first strike pays as it lands; one cancelled never does.
    const go = note === undefined && !promptOnly ? quickRollFrom : rollFrom;
    go(from, ask, landed, {
      face: { text: `Strike ${String(n)} of ${String(total)}` },
      afterHit: { expr: a.damage, go: () => undefined, ask: weaponDamage(a) },
      next: () => nextStrike(from, rowKey),
      // The strikes left, all at once: paid once, never an attack of the Attack action.
      ...(batchLanded === undefined || total - n < 1
        ? {}
        : {
            batch: {
              max: () => total - n + 1,
              unit: 'strike',
              onBatchLanded: batchLanded,
            },
          }),
    });
  };
  /** The Flurry's next strike, offered while one is left. */
  const nextStrike = (from: HTMLElement | null, rowKey: string): NextAttack | undefined => {
    const v = attackVolleyStore.getState().volleys[flurryKey(rowKey)];
    if (v === undefined || v.made >= v.total) return undefined;
    return {
      label: 'Next strike',
      words: `${String(v.made + 1)} of ${String(v.total)}`,
      go: () => strikeAgain(from, rowKey),
    };
  };
  /** The Flurry's next strike, from its row or the last strike's result: it spends nothing. */
  const strikeAgain = (from: HTMLElement | null, rowKey: string, promptOnly = false) => {
    const key = flurryKey(rowKey);
    const v = attackVolleyStore.getState().volleys[key];
    if (v === undefined) return;
    openStrike(
      from,
      rowKey,
      v.made + 1,
      v.total,
      () => void advanceVolley(key),
      undefined,
      promptOnly,
      (count) => {
        for (let i = 0; i < count; i++) advanceVolley(key);
      },
    );
  };
  /**
   * Flurry of Blows rolled from its Use (the action row `rowKey`), when the
   * character has an Unarmed Strike to make it with: the first strike's
   * prompt, which pays (`pay`, true once paid) only as it lands, so a cancel
   * spends nothing. Then each strike's result offers the next.
   */
  const flurryAttack =
    unarmed === undefined
      ? undefined
      : {
          key: flurryKey,
          open: (from: HTMLElement | null, rowKey: string, note: string, pay: () => boolean) => {
            const total = flurryStrikeCount(doc);
            const begin = (made: number) => {
              if (!pay()) return;
              startVolley({
                key: flurryKey(rowKey),
                charId: doc.id,
                kind: 'flurry',
                label: 'Flurry of Blows',
                unit: 'strike',
                total,
                made,
              });
            };
            openStrike(from, rowKey, 1, total, () => begin(1), note, false, begin);
          },
          again: strikeAgain,
        };
  return {
    attacksAllowed,
    markSurge,
    flurryAttack,
    powerClaims,
    opportunityInPlay,
    markAttack,
    attackBatch,
    nextAttack,
    markOnce,
    riderLift,
    weaponDamage,
    riderDamage,
    weaponChip,
  };
}

/** What attackTurn gives the Play tab. */
export type AttackTurn = ReturnType<typeof attackTurn>;
