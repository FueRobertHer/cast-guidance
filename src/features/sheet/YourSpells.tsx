import { AlertTriangle, ChevronRight, Search } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { Entity } from '@/data5e/copyMod';
import { hasSpellAttack, needsConcentration } from '@/data5e/spellFacts';
import { d20Expr } from '@/dice/expr';
import { d20Effects } from '@/engine/conditions';
import { knockedOut } from '@/engine/effectLife';
import { ADDED_SLOTS_USAGE } from '@/engine/effects/addedSpells';
import { defensesInForce, rollEffects } from '@/engine/playRules';
import {
  type Ability,
  type CharacterDoc,
  type DerivedSheet,
  type PlayState,
  refUid,
  type SpellcastingBlock,
} from '@/engine/types';
import { signed } from '@/lib/signed';
import { type ConditionLimits, conditionLimits } from '@/play/conditionEffects';
import {
  conditionsInForce,
  hpLimits,
  saveDcLoweredBy,
  saveDcRaisedBy,
  withMoments,
} from '@/play/effectsInPlay';
import { spellAttackModifiers } from '@/play/spellAttacks';
import { countPrepared, spellLimits } from '@/play/spellTrim';
import type { DocUpdater } from '@/stores/characterSession';
import type { SelfHurt } from '@/stores/heldRoll';
import { type Notice, notify } from '@/stores/notices';
import { Badge, badgeClass } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { chipClass } from '@/ui/Chip';
import type { ChipWear } from '@/ui/ChipFace';
import {
  conditionWear,
  type D20Ask,
  d20Ask,
  effectLines,
  noteLines,
  rollWear,
  useIgnoreOnce,
} from '@/ui/d20Tests';
import { PackProblem } from '@/ui/PackProblem';
import { Sheet } from '@/ui/sheet';
import { cardClass, openListClass } from '@/ui/surfaces';
import { fieldClass } from '@/ui/TextField';
import { RemoveAddedSpell } from './AddSpellSheet';
import {
  grantBlock,
  grantCast,
  grantNumbersKey,
  grantRowKey,
  grantSlotBlock,
  grantUsedUp,
  ritualWay,
  type SpellCast,
} from './castPlan';
import { castingEconomy } from './castResources';
import { selfDamageAfter } from './HpSheet';
import { RollEffectCue } from './RollEffectCue';
import { pricedRollEffects } from './rollPrice';
import { classifyKnown, OVER } from './SpellManager';
import { SpellSlots } from './SpellSlots';
import { EndButton, NoSpellsCue, SaveDcBadge } from './spellcastingMarks';
import { findSpell, spellShelved, useSpellData } from './spellData';
import { grantedSpellName, spellMeta, spellSaves } from './spellMeta';
import { applyHp, concentrationOwed, type OwedSave } from './tabs/play/hp';
import { GrantUsesBadge, SpellRowLine } from './tabs/play/SpellRowLine';
import { spellRowModel } from './tabs/play/spellRows';
import { useConditionEntry } from './useConditionEntry';

type Granted = DerivedSheet['grantedSpells'][number];

interface OwnSpell {
  name: string;
  /** The name its grant was written with (`SpellCast.grantedAs`). */
  grantedAs?: string;
  source: string;
  entity: Entity | undefined;
  /** A level from the spell's file: none means it has none, or has not arrived. */
  level: number | undefined;
  always: boolean;
  /** The class whose spell it is, for what reaches only that class's spells. */
  className: string | undefined;
}

/** Whether a class chooses from its spells each day, so a known spell can sit unprepared. */
const preparesSpells = (block: SpellcastingBlock) =>
  block.mode === 'prepared' || block.mode === 'spellbook';

const byName = (a: OwnSpell, b: OwnSpell) => a.name.localeCompare(b.name);
const levelLabel = (level: number) => (level === 0 ? 'Cantrips' : `Level ${level}`);

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Above each level's spells: what the player has left to cast them with,
 * another class's pact slots included, as the cast prompt offers them.
 */
export function levelCaption(block: SpellcastingBlock, play: PlayState, level: number): string {
  if (level === 0) return 'at will';
  if (block.mysticArcanum?.includes(level) === true) {
    return `Mystic Arcanum ${play.arcanumUsed?.includes(level) === true ? 'used' : 'ready'}`;
  }
  const parts: string[] = [];
  const total = block.slots[level - 1] ?? 0;
  if (total > 0) {
    parts.push(`${plural(Math.max(0, total - (play.slotsSpent[level - 1] ?? 0)), 'slot')} left`);
  }
  const pact = block.pactSlots ?? block.sharedPactSlots;
  if (pact !== undefined && pact.level >= level) {
    const left = Math.max(0, pact.count - play.pactSlotsSpent);
    parts.push(`${plural(left, 'pact slot')} left`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'no slots at this level';
}

/** What every row needs from the page. */
interface RowContext {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  update: DocUpdater;
  /**
   * A spell attack chip's roll, marked as the attack `of` (the spell's name);
   * `className` is whose spell it is (Innate Sorcery), `ability` what it is
   * cast with (Elven Accuracy).
   */
  rollAttack: (
    modifier: number,
    label: string,
    of: string,
    className?: string,
    range?: 'melee' | 'ranged',
    ability?: Ability,
    /** The spell's own crit range (Blade of Disaster's 18 to 20). */
    critFrom?: number,
  ) => () => D20Ask;
  /** The conditions on the attack chips. */
  wear: ChipWear;
  /** On Cast and the dice chip that casts: only what stops casting. */
  castWear: ChipWear;
  /** What the conditions in force stop: speech, for the verbal warning. */
  limits: ConditionLimits;
  entityOf: (ref: { name: string; source: string }) => Entity | undefined;
  /** Whether a spell is one the free rules leave out (`spellShelved`), whose row says so. */
  outsideFreeRulesOf: (ref: { name: string; source: string }) => boolean;
  /** What raised a class's save DC (Innate Sorcery), for its ring. */
  dcRaisedBy: (block: SpellcastingBlock) => string[];
  /** What lowered it, for its red ring. */
  dcLoweredBy: (block: SpellcastingBlock) => string[];
  /** The registry's lookups: what a carried item's charges cast (`SpellCast.entities`). */
  entities: SpellCast['entities'];
  /** Finds a homebrew condition's entry, so one a cast's moment adds settles HP (`hpLimits`). */
  conditionEntry: (name: string) => unknown;
  /** Damage a spell deals its caster (a misfire), through their defenses (`SpellCast.selfHurt`). */
  selfHurt: NonNullable<SpellCast['selfHurt']>;
}

/** Prepares a class's known spell, or unprepares it, as Choose's Prepare does. */
function setPrepared(
  update: DocUpdater,
  block: SpellcastingBlock,
  ref: { name: string; source: string },
  on: boolean,
): void {
  update(
    (d) => {
      const sc = d.spellcasting[block.classUid] ?? { known: [], prepared: [] };
      d.spellcasting[block.classUid] = sc;
      const uid = refUid(ref);
      const at = sc.prepared.findIndex((r) => refUid(r) === uid);
      if (on && at < 0) sc.prepared.push({ name: ref.name, source: ref.source });
      if (!on && at >= 0) sc.prepared.splice(at, 1);
    },
    `${on ? 'Prepared' : 'Unprepared'} ${ref.name}`,
  );
}

/** A spell cast with the class's slots: known, prepared or always prepared. */
function SlotSpellRow({
  spell,
  block,
  muted = false,
  withLevel = false,
  preparing,
  onPrepared,
  ctx,
}: {
  spell: OwnSpell;
  block: SpellcastingBlock;
  /** Known but not prepared: it casts only as a ritual, if at all. */
  muted?: boolean;
  withLevel?: boolean;
  /** For a class that prepares: Prepare on the row, or Unprepare under its rules. */
  preparing?: 'prepare' | 'unprepare';
  /** Said once it prepares or unprepares, so focus can follow the row. */
  onPrepared?: (on: boolean) => void;
  ctx: RowContext;
}) {
  const { doc, sheet, update } = ctx;
  const { name, source, entity } = spell;
  // Nothing says what a spell no file holds is, so it casts as level 1, with
  // the ways to cast it on show in the prompt and the player's to change.
  const level = spell.level ?? 1;
  const ritual = ritualWay(sheet, block, entity, doc.rulesVersion, !muted);
  // An unprepared spell casts only as a ritual, from a wizard's spellbook;
  // one whose level no file says is left to the player, as it was.
  const casts = !muted || ritual === 'only' || spell.level === undefined;
  const prepare = (on: boolean) => {
    setPrepared(update, block, spell, on);
    onPrepared?.(on);
  };
  const cast: SpellCast = {
    doc,
    sheet,
    update,
    hp: hpLimits(sheet, doc.rulesVersion, ctx.conditionEntry),
    info: {
      name,
      source,
      concentration: needsConcentration(entity),
      economy: castingEconomy(entity),
    },
    ...(spell.grantedAs === undefined ? {} : { grantedAs: spell.grantedAs }),
    entity,
    level,
    block,
    abilityModifier: sheet.abilities[block.ability].mod,
    attack: hasSpellAttack(entity),
    entities: ctx.entities,
    selfHurt: ctx.selfHurt,
    ritual,
  };
  const model = spellRowModel(entity, cast, { block }, ctx.limits);
  const meta = spellMeta(entity, { withLevel, concentrating: model.running });
  const locked =
    block.learnable !== undefined &&
    spell.level !== undefined &&
    spell.level > block.learnable.upTo;
  return (
    <SpellRowLine
      surface="spells"
      rowKey={refUid(spell)}
      name={name}
      source={source}
      version={doc.rulesVersion}
      subtitle={
        spell.always ? `${block.className} spell · always prepared` : `${block.className} spell`
      }
      model={model}
      muted={muted}
      outsideFreeRules={ctx.outsideFreeRulesOf({ name, source })}
      rulesFooter={
        preparing === 'unprepare' ? (
          <Sheet.Close asChild>
            <Button variant="outline" block onClick={() => prepare(false)}>
              Unprepare {name}
            </Button>
          </Sheet.Close>
        ) : undefined
      }
      chips={
        casts
          ? {
              cast,
              rollAttack: (a) =>
                ctx.rollAttack(
                  a.modifier,
                  `${name} spell attack`,
                  name,
                  spell.className,
                  a.range,
                  block.ability,
                  spellAttackModifiers(entity)?.critFrom,
                ),
              wear: ctx.wear,
              castWear: ctx.castWear,
              castButton: !model.running,
              castTitle:
                level === 0 && spell.level !== undefined
                  ? 'Cast cantrip (marks the action economy its casting time uses)'
                  : 'Cast: choose how to cast it',
            }
          : undefined
      }
      slots={{
        marks: (
          <>
            {spell.always && <Badge>Always</Badge>}
            {locked && !spell.always && (
              <span className={badgeClass('guide')}>Above your level</span>
            )}
            {muted && ritual === 'only' && <Badge tone="arcane">Ritual</Badge>}
          </>
        ),
        under: meta === '' ? undefined : meta,
        leading: (
          <>
            {preparing === 'prepare' && (
              <button
                type="button"
                aria-label={`Prepare ${name}`}
                onClick={() => prepare(true)}
                className={chipClass('outline')}
              >
                Prepare
              </button>
            )}
            {casts && spellSaves(entity).length > 0 && (
              <SaveDcBadge
                value={block.saveDc.value}
                raisedBy={ctx.dcRaisedBy(block)}
                loweredBy={ctx.dcLoweredBy(block)}
                short
              />
            )}
          </>
        ),
        trailing: model.running && (
          <EndButton
            name={name}
            update={update}
            hp={hpLimits(sheet, doc.rulesVersion, ctx.conditionEntry)}
          />
        ),
      }}
    />
  );
}

/** An innate grant: no slot, its own pool of uses when it has one, or an item's charges. */
function InnateSpellRow({
  grant,
  spell,
  ctx,
}: {
  grant: Granted;
  spell: OwnSpell;
  ctx: RowContext;
}) {
  const { doc, sheet, update } = ctx;
  const { name, source, entity } = spell;
  const numbers = grantCast(grant, sheet);
  const limited =
    grant.resourceKey !== undefined
      ? sheet.resources.find((r) => r.key === grant.resourceKey)
      : undefined;
  const remaining =
    limited !== undefined
      ? limited.max - (doc.play.resources.find((r) => r.key === limited.key)?.used ?? 0)
      : undefined;
  const cast: SpellCast = {
    doc,
    sheet,
    update,
    hp: hpLimits(sheet, doc.rulesVersion, ctx.conditionEntry),
    info: {
      name,
      source,
      concentration: needsConcentration(entity),
      economy: castingEconomy(entity),
    },
    grantedAs: grant.name,
    entity,
    level: spell.level ?? 1,
    // A spell added "With your slots" spends a class's slots, as Play's row does.
    block: grantSlotBlock(grant, sheet, doc.classes),
    className: grant.className,
    ...(grant.usage === ADDED_SLOTS_USAGE ? { outsideClass: true as const } : {}),
    abilityModifier: numbers.mod,
    grantPool:
      limited === undefined
        ? undefined
        : { key: limited.key, label: grant.origin, max: limited.max },
    numbers: grantNumbersKey(grant),
    attack: hasSpellAttack(entity) && numbers.attack !== undefined,
    entities: ctx.entities,
    selfHurt: ctx.selfHurt,
  };
  const model = spellRowModel(entity, cast, { grant }, ctx.limits);
  const meta = spellMeta(entity, { withLevel: true, concentrating: model.running });
  return (
    <SpellRowLine
      surface="spells"
      name={name}
      source={source}
      version={doc.rulesVersion}
      subtitle={grant.origin}
      model={model}
      outsideFreeRules={ctx.outsideFreeRulesOf({ name, source })}
      rulesFooter={
        grant.added ? (
          <RemoveAddedSpell name={grant.name} label={name} update={update} />
        ) : undefined
      }
      chips={{
        cast,
        rollAttack: (a) =>
          ctx.rollAttack(
            a.modifier,
            `${name} spell attack`,
            name,
            spell.className,
            a.range,
            grant.ability,
            spellAttackModifiers(entity)?.critFrom,
          ),
        wear: ctx.wear,
        castWear: ctx.castWear,
        // Rolling is always allowed, but a spent grant with nothing else to
        // cast it with must not go on marking your action and your
        // concentration.
        usedUp: grantUsedUp(cast, remaining),
        castButton: !model.running,
        castTitle:
          cast.block === undefined && limited === undefined
            ? 'Cast (no slot)'
            : 'Cast: choose how to cast it',
      }}
      slots={{
        marks: (
          <>
            {grant.added && <Badge tone="guide">Outside your class</Badge>}
            {remaining !== undefined && limited !== undefined && (
              <GrantUsesBadge
                usage={grant.usage}
                origin={grant.origin}
                remaining={remaining}
                max={limited.max}
              />
            )}
          </>
        ),
        under: meta === '' ? undefined : meta,
        leading: spellSaves(entity).length > 0 && numbers.dc !== undefined && (
          <Badge tone="arcane">DC {numbers.dc}</Badge>
        ),
        trailing: model.running && (
          <EndButton
            name={name}
            update={update}
            hp={hpLimits(sheet, doc.rulesVersion, ctx.conditionEntry)}
          />
        ),
      }}
    />
  );
}

/** A heading with its caption, over a list of rows. */
function SpellGroup({
  title,
  caption,
  children,
}: {
  title: string;
  caption?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-1">
        <h3 className="text-heading">{title}</h3>
        {caption !== undefined && (
          <span className="text-caption text-ink-muted tabular-nums">{caption}</span>
        )}
      </div>
      <div className={openListClass}>{children}</div>
    </section>
  );
}

/** One casting class: its card, then its spells by level. */
function ClassSection({
  block,
  granted,
  showSlots,
  shared,
  search,
  filter,
  settling,
  ctx,
}: {
  block: SpellcastingBlock;
  /** The always-prepared grants this class casts. */
  granted: readonly Granted[];
  showSlots: boolean;
  shared: boolean;
  /** The search field, which sits under the first class's card (DS-001 SpellsScreen). */
  search: ReactNode;
  filter: string;
  settling: boolean;
  ctx: RowContext;
}) {
  const { doc, update, entityOf } = ctx;
  const play = doc.play;
  const state = doc.spellcasting[block.classUid] ?? { known: [], prepared: [] };
  const levelOf = (ref: { name: string; source: string }) => {
    const level = entityOf(ref)?.level;
    return typeof level === 'number' ? level : undefined;
  };
  // A spell prepared or unprepared moves to another list, taking the focused
  // control with it: focus follows it to its row's name, or to the fold.
  const [moved, setMoved] = useState<{ uid: string; on: boolean } | null>(null);
  const list = useRef<HTMLElement>(null);
  const fold = useRef<HTMLElement>(null);
  useEffect(() => {
    if (moved === null) return;
    const row = [...(list.current?.querySelectorAll<HTMLElement>('[data-spell-row]') ?? [])].find(
      (r) => r.dataset.spellRow === moved.uid,
    );
    // Prepared, it lands in its level; unprepared, in the fold, which may be shut.
    const target = moved.on
      ? row?.closest('details') === null
        ? row.querySelector('button')
        : null
      : row?.closest('details') != null
        ? fold.current
        : null;
    if (target == null) return;
    target.focus();
    setMoved(null);
  });

  // Always prepared first: a domain spell also picked by hand is one row.
  // A class's or subclass's grant sits here as its own; any other sits here
  // because it casts with this class's ability, which does not make it this
  // class's spell: a species' or feat's is no one's, unless the class picked
  // it too. The two may write it under its two names, so they are told apart by
  // the one it shows.
  const shownName = (ref: { name: string; source: string }) =>
    grantedSpellName(entityOf(ref), ref.name).toLowerCase();
  const alwaysNames = new Set(granted.map(shownName));
  const picked = new Set([...state.known, ...state.prepared].map(shownName));
  const own = new Map<string, OwnSpell>();
  for (const g of granted) {
    const entity = entityOf(g);
    own.set(shownName(g), {
      name: grantedSpellName(entity, g.name),
      grantedAs: g.name,
      source: g.source,
      entity,
      level: typeof entity?.level === 'number' ? entity.level : undefined,
      always: true,
      className: g.className ?? (picked.has(shownName(g)) ? block.className : undefined),
    });
  }
  for (const ref of [...state.known, ...state.prepared]) {
    if (alwaysNames.has(shownName(ref)) || own.has(refUid(ref))) continue;
    own.set(refUid(ref), {
      ...ref,
      entity: entityOf(ref),
      level: levelOf(ref),
      always: false,
      className: block.className,
    });
  }

  const preparedUids = new Set(state.prepared.map(refUid));
  const byLevel = new Map<number, OwnSpell[]>();
  const pending: OwnSpell[] = [];
  const unknown: OwnSpell[] = [];
  const notPrepared: OwnSpell[] = [];
  const f = filter.trim().toLowerCase();
  const shown = [...own.values()].filter((s) => s.name.toLowerCase().includes(f));
  for (const s of shown) {
    if (s.entity === undefined && settling) pending.push(s);
    else if (preparesSpells(block) && !s.always && s.level !== 0 && !preparedUids.has(refUid(s))) {
      notPrepared.push(s);
    } else if (s.level === undefined) unknown.push(s);
    else byLevel.set(s.level, [...(byLevel.get(s.level) ?? []), s]);
  }

  const limits = spellLimits(block);
  const { cantrips, leveled } = classifyKnown(state.known, levelOf, limits);
  const count = preparesSpells(block)
    ? { n: countPrepared(state.prepared, limits, levelOf), max: limits.prepared, word: 'prepared' }
    : limits.known !== undefined
      ? { n: leveled, max: limits.known, word: 'known' }
      : { n: leveled + cantrips, max: undefined, word: 'known' };

  return (
    <section ref={list} className="flex flex-col gap-3">
      <div className={`${cardClass} flex flex-col gap-3`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 className="font-display text-title-card">{block.className} spells</h2>
          <span className="text-caption text-ink-muted tabular-nums">
            <span className={count.max !== undefined && count.n > count.max ? OVER : undefined}>
              {count.max !== undefined ? `${count.n} of ${count.max}` : count.n}
            </span>{' '}
            {count.word}
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          <SaveDcBadge
            value={block.saveDc.value}
            raisedBy={ctx.dcRaisedBy(block)}
            loweredBy={ctx.dcLoweredBy(block)}
          />
          <Badge tone="arcane">
            Attack <strong>{signed(block.attackMod.value)}</strong>
          </Badge>
          <Badge>{block.ability.toUpperCase()}</Badge>
        </div>
        <NoSpellsCue sheet={ctx.sheet} />
        <SpellSlots
          block={block}
          play={play}
          update={update}
          showSlots={showSlots}
          shared={shared}
          framed
        />
      </div>
      {search}
      {shown.length === 0 && (
        <p className="px-1 text-body text-ink-muted">
          {f === ''
            ? `No ${block.className} spells yet. Pick some under Choose.`
            : `No ${block.className} spells match “${filter.trim()}”.`}
        </p>
      )}
      {[...byLevel.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([level, spells]) => (
          <SpellGroup
            key={level}
            title={levelLabel(level)}
            caption={levelCaption(block, play, level)}
          >
            {[...spells].sort(byName).map((s) => (
              <SlotSpellRow
                key={refUid(s)}
                spell={s}
                block={block}
                preparing={
                  preparesSpells(block) && !s.always && s.level !== 0 ? 'unprepare' : undefined
                }
                onPrepared={(on) => setMoved({ uid: refUid(s), on })}
                ctx={ctx}
              />
            ))}
          </SpellGroup>
        ))}
      {unknown.length > 0 && (
        <SpellGroup title="Level unknown">
          {[...unknown].sort(byName).map((s) => (
            <SlotSpellRow key={refUid(s)} spell={s} block={block} ctx={ctx} />
          ))}
        </SpellGroup>
      )}
      {/* The name still opens the rules sheet, which says what became of the
          file and can ask again. Its level decides what casting it spends, so
          until the file is here the row offers no way to cast it. */}
      {pending.length > 0 && (
        <SpellGroup title="Waiting for spell details">
          {[...pending].sort(byName).map((s) => (
            <SpellRowLine
              key={refUid(s)}
              surface="spells"
              name={s.name}
              source={s.source}
              version={doc.rulesVersion}
              subtitle={`${block.className} spell`}
              muted
            />
          ))}
        </SpellGroup>
      )}
      {/* Folded rather than gone: a wizard's spellbook, a tap from preparing
          each, and its rituals still cast as rituals with no slot. */}
      {notPrepared.length > 0 && (
        <details
          open={f !== ''}
          className="cg-card group overflow-hidden rounded-card bg-surface shadow-card ring ring-line ring-inset"
        >
          <summary
            ref={fold}
            className="flex min-h-tap cursor-pointer list-none items-center gap-2 px-4 py-2 text-body-strong"
          >
            <ChevronRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink-muted transition-transform duration-200 group-open:rotate-90"
            />
            Not prepared
            <span className="ml-auto font-normal text-caption text-ink-muted tabular-nums">
              {notPrepared.length}
            </span>
          </summary>
          <div className="flex flex-col divide-y divide-line border-line border-t">
            {[...notPrepared]
              .sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || byName(a, b))
              .map((s) => (
                <SlotSpellRow
                  key={refUid(s)}
                  spell={s}
                  block={block}
                  muted
                  withLevel
                  preparing="prepare"
                  onPrepared={(on) => setMoved({ uid: refUid(s), on })}
                  ctx={ctx}
                />
              ))}
          </div>
        </details>
      )}
    </section>
  );
}

/**
 * The Spells tab's first view: the character's own spells by level, each with
 * the one thing a player does with it (DS-001 SpellRow, SpellsScreen). Choosing
 * them is the tab's other view.
 */
export function YourSpells({
  doc,
  sheet,
  built,
  update,
}: {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  /** The sheet from the build alone, to say what an effect in play raised. */
  built?: DerivedSheet | null;
  update: DocUpdater;
}) {
  const { registry, entities, spellsMissing, spellPacks, spellsSettling } = useSpellData(
    sheet,
    doc,
  );
  const ignore = useIgnoreOnce(JSON.stringify(doc.play.conditions));
  const [filter, setFilter] = useState('');
  const conditionEntry = useConditionEntry(registry, doc.rulesVersion);

  // One the character is immune to is held off, as one switched off is.
  const conditions = conditionsInForce(doc.play.conditions, sheet.conditionImmunities);
  const attackEffects = d20Effects(
    conditions,
    doc.rulesVersion,
    { kind: 'attack' },
    { immune: sheet.conditionImmunities },
  );
  const rollAttack =
    (
      modifier: number,
      label: string,
      of: string,
      className?: string,
      range?: 'melee' | 'ranged',
      ability?: Ability,
      spellCritFrom?: number,
    ) =>
    () =>
      d20Ask(d20Expr(modifier), {
        label,
        effects: attackEffects,
        ignored: ignore.take('attack', attackEffects),
        riders: pricedRollEffects(
          rollEffects(sheet, {
            kind: 'attack',
            attack: 'spell',
            ...(className === undefined ? {} : { className }),
            // A melee spell attack is a melee attack (flanking, a melee rider).
            ...(range === undefined ? {} : { range }),
            ...(ability === undefined ? {} : { ability }),
          }),
          sheet,
          doc.play,
        ),
        settlesOnNatural: true,
        attack: {
          by: doc.id,
          of,
          critFrom: Math.min(sheet.critRange?.min ?? 20, spellCritFrom ?? 20),
        },
      });
  const limits = conditionLimits(conditions, doc.rulesVersion);
  const defenses = defensesInForce(sheet, conditions, doc.rulesVersion);
  /**
   * Damage the character's own spell deals them (Jim's Magic Missile's
   * misfire), through the defenses that always hold. Play's HP card is not
   * here, so it lands as one change: temp HP first, a drop to 0 knocking
   * them out, and the concentration save it owes said in the notice.
   */
  const selfHurt = (amount: number, damageType: string | undefined): SelfHurt => {
    const { taken, why, note } = selfDamageAfter(amount, damageType, defenses);
    const kind = damageType === undefined ? '' : ` ${damageType}`;
    return {
      taken,
      why,
      ...(note === undefined ? {} : { note }),
      apply: () => {
        if (taken <= 0) return;
        const hp = hpLimits(sheet, doc.rulesVersion, conditionEntry);
        const after: {
          currentHp: number;
          tempHp: number;
          save: OwedSave | null;
          out?: ReturnType<typeof knockedOut>;
        } = { currentHp: doc.play.currentHp, tempHp: doc.play.tempHp, save: null };
        update(
          (d) => {
            applyHp(d.play, -taken, sheet.maxHp.value);
            // Dropping to 0 knocks them out: concentration ends, and what 0 HP sets off fires.
            if (d.play.currentHp === 0) after.out = knockedOut(d.play, hp);
            else after.save = concentrationOwed(d.play, taken, doc.rulesVersion);
            after.currentHp = d.play.currentHp;
            after.tempHp = d.play.tempHp;
          },
          `Took ${String(taken)}${kind} damage`,
        );
        const { save } = after;
        const took: Notice = {
          title: `Took ${String(taken)}${kind} damage`,
          detail: [
            `${String(after.currentHp)} HP${after.tempHp > 0 ? `, ${String(after.tempHp)} temp` : ''}`,
            save === null ? '' : `Roll a ${save.label} for ${save.focus.label}`,
          ]
            .filter((w) => w !== '')
            .join('. '),
          tone: 'info',
        };
        notify(withMoments(took, after.out?.moments) ?? took);
      },
    };
  };
  const entityOf = (ref: { name: string; source: string }) =>
    findSpell(registry, ref.name, ref.source, doc.rulesVersion);
  const ctx: RowContext = {
    doc,
    sheet,
    update,
    conditionEntry,
    rollAttack,
    wear: rollWear(conditions, attackEffects, ignore.armed('attack'), limits.noActions),
    castWear: conditionWear(conditions, limits.noActions),
    limits,
    entityOf,
    outsideFreeRulesOf: (ref) => spellShelved(registry, ref.name, ref.source),
    dcRaisedBy: (block) => saveDcRaisedBy(block, built),
    dcLoweredBy: (block) => saveDcLoweredBy(block, built),
    entities,
    selfHurt,
  };

  // Always prepared grants cast with a class's slots, so they sit in its list.
  const blockFor = (g: Granted) => grantBlock(g, sheet, doc.classes) ?? sheet.spellcasting[0];
  const alwaysPrepared = sheet.grantedSpells.filter((g) => g.usage === 'prepared');
  const innate = sheet.grantedSpells.filter((g) => g.usage !== 'prepared');
  const f = filter.trim().toLowerCase();
  const innateShown = innate.filter((g) => g.name.toLowerCase().includes(f));
  const anySpells =
    sheet.grantedSpells.length > 0 ||
    sheet.spellcasting.some((sc) => {
      const state = doc.spellcasting[sc.classUid];
      return (state?.known.length ?? 0) + (state?.prepared.length ?? 0) > 0;
    });
  const anyAttack = [
    ...sheet.spellcasting.flatMap((sc) => {
      const state = doc.spellcasting[sc.classUid];
      return [...(state?.known ?? []), ...(state?.prepared ?? [])];
    }),
    ...sheet.grantedSpells,
  ].some((s) => hasSpellAttack(entityOf(s)));
  const slotClass = sheet.spellcasting.findIndex((b) => b.slots.some((n) => n > 0));

  return (
    <div className="flex flex-col gap-4">
      {spellsMissing && <PackProblem packs={spellPacks} what="the spell list" />}
      {limits.noActions.length > 0 && (
        <span className="flex items-center gap-1 px-1 text-caption text-guide">
          <AlertTriangle size={14} className="shrink-0" /> Can&apos;t take actions (
          {limits.noActions.join(', ')})
        </span>
      )}
      {anyAttack && (
        <RollEffectCue
          heading="Spell attacks"
          lines={effectLines(attackEffects)}
          notes={noteLines(attackEffects)}
          rolls="attack roll"
          ignored={ignore.armed('attack')}
          onIgnore={() => ignore.toggle('attack')}
        />
      )}
      {sheet.spellcasting.map((block, index) => (
        <ClassSection
          key={block.classUid}
          block={block}
          granted={alwaysPrepared.filter((g) => blockFor(g) === block)}
          showSlots={index === slotClass}
          shared={sheet.spellcasting.length > 1}
          search={
            index === 0 && anySpells ? (
              <div className="relative">
                <Search
                  size={20}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-3.5 left-3.5 text-ink-muted"
                />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  aria-label="Search your spells"
                  placeholder="Search your spells"
                  className={`${fieldClass} pl-10.5`}
                />
              </div>
            ) : undefined
          }
          filter={filter}
          settling={spellsSettling}
          ctx={ctx}
        />
      ))}
      {innateShown.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="px-1 text-heading">Innate &amp; granted spells</h2>
          <div className={openListClass}>
            {innateShown.map((g) => {
              const entity = entityOf(g);
              const spell: OwnSpell = {
                name: grantedSpellName(entity, g.name),
                grantedAs: g.name,
                source: g.source,
                entity,
                level: typeof entity?.level === 'number' ? entity.level : undefined,
                always: false,
                className: g.className,
              };
              return entity === undefined && spellsSettling ? (
                <SpellRowLine
                  key={grantRowKey(g)}
                  surface="spells"
                  name={spell.name}
                  source={g.source}
                  version={doc.rulesVersion}
                  subtitle={g.origin}
                  muted
                />
              ) : (
                <InnateSpellRow key={grantRowKey(g)} grant={g} spell={spell} ctx={ctx} />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
