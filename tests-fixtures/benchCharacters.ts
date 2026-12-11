/**
 * The two characters `bun run bench` measures a Play tap on, built from the
 * pinned game data: a Wizard 11 concentrating on Bless, with Bless and Shield
 * of Faith in play and Frightened, and a Fighter 11 in chain mail with a
 * shield, a longsword and a longbow, Bless in play and Poisoned. Both have
 * every build prompt answered. The game data is never in the repo, so a test
 * that uses them reads a release file (`BENCH_RELEASE`) and skips without one.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Entity } from '@/data5e/copyMod';
import type { EntityRegistry } from '@/data5e/normalize';
import { deriveSheet } from '@/engine/derive';
import { spellFitsQuery } from '@/engine/spellQuery';
import {
  type ActiveEffect,
  type CharacterDoc,
  type ChoicePrompt,
  type EngineContext,
  type EntityRef,
  newCharacterDoc,
} from '@/engine/types';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const refOf = (e: Entity): EntityRef => ({ name: str(e.name), source: str(e.source) });
const uidOf = (r: EntityRef) => `${r.name}|${r.source}`;

/**
 * The release file `BENCH_RELEASE` names (a JSON object of data path to file
 * body, the format `scripts/rules-diff.ts` caches), or undefined when it is
 * unset or not there.
 */
export function benchReleaseFiles(): Map<string, unknown> | undefined {
  const file = process.env.BENCH_RELEASE;
  if (file === undefined || file === '' || !existsSync(file)) return undefined;
  const body = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  return new Map(Object.entries(body));
}

/** A build with every open prompt answered by its first usable options. */
function settle(doc: CharacterDoc, ctx: EngineContext, spellsFor: (p: ChoicePrompt) => string[]) {
  let sheet = deriveSheet(doc, ctx);
  for (let round = 0; round < 6; round++) {
    let changed = false;
    for (const p of sheet.pending) {
      if (doc.choices[p.id] !== undefined) continue;
      const usable = p.options.filter((o) => o.disabled === undefined);
      const pool =
        p.options.length > 0
          ? (usable.length > 0 ? usable : p.options).map((o) => o.id)
          : spellsFor(p);
      if (pool.length === 0) continue;
      doc.choices[p.id] = pool.slice(0, Math.max(1, Math.min(p.count, pool.length)));
      changed = true;
    }
    if (!changed) break;
    sheet = deriveSheet(doc, ctx);
  }
  return sheet;
}

/** A level 11 character of one class, answered, with abilities and gear for the role. */
function build(
  registry: EntityRegistry,
  context: EngineContext,
  spellsFor: (p: ChoicePrompt) => string[],
  className: string,
  abilities: CharacterDoc['abilities']['base'],
  gear: string[],
  dataTag: string,
): CharacterDoc {
  const classes = registry.byType('class');
  const cls =
    classes.find((c) => str(c.name) === className && str(c.source) === 'XPHB') ??
    classes.find((c) => str(c.name) === className);
  if (cls === undefined) throw new Error(`no ${className} class in the release`);
  const ref = refOf(cls);
  const subclass = registry
    .byType('subclass')
    .find((s) => str(s.className) === ref.name && str(s.classSource) === ref.source);
  const doc = newCharacterDoc(`bench-${className}`, `Bench ${className}`, dataTag);
  doc.rulesVersion = ref.source === 'XPHB' ? '2024' : '2014';
  doc.abilities = { method: 'manual', base: abilities };
  doc.classes = [
    { ref, ...(subclass === undefined ? {} : { subclass: refOf(subclass) }), levels: 11, hp: [] },
  ];
  settle(doc, context, spellsFor);
  doc.equipment = gear.flatMap((name, i) => {
    const item = registry
      .byType('baseitem')
      .find((e) => str(e.name) === name && str(e.source) === 'XPHB');
    if (item === undefined) throw new Error(`no ${name} in the release`);
    return [{ id: `g${i}`, ref: refOf(item), qty: 1, equipped: true, attuned: false }];
  });
  doc.play.hpInitialized = true;
  return doc;
}

/**
 * The bench's caster and martial, from a registry built over the pinned
 * release with its built-in rules, and the engine context made from it.
 */
export function benchCharacters(
  registry: EntityRegistry,
  context: EngineContext,
  dataTag: string,
): { caster: CharacterDoc; martial: CharacterDoc } {
  const spells = registry.byType('spell');
  const spellsFor = (p: ChoicePrompt): string[] =>
    p.spellQuery === undefined
      ? []
      : spells
          .filter((s) => spellFitsQuery(s, p.spellQuery as never))
          .map((s) => uidOf(refOf(s)))
          .sort();

  const caster = build(
    registry,
    context,
    spellsFor,
    'Wizard',
    { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 },
    ['Quarterstaff', 'Dagger'],
    dataTag,
  );
  // Fill the spell list the way a played caster has it: every class spell up to
  // the slots the sheet offers, prepared as far as the sheet allows.
  const block = deriveSheet(caster, context).spellcasting[0];
  if (block === undefined) throw new Error('the bench caster has no spellcasting');
  const byName = spells
    .filter((s) => str(s.source) === 'XPHB' && typeof s.level === 'number' && s.level <= 6)
    .sort((x, y) => str(x.name).localeCompare(str(y.name)));
  const cantrips = byName.filter((s) => s.level === 0).slice(0, block.cantripsKnown ?? 4);
  const leveled = byName.filter((s) => s.level !== 0).slice(0, block.preparedMax ?? 14);
  caster.spellcasting[block.classUid] = {
    known: [...cantrips, ...leveled].map(refOf),
    prepared: leveled.map(refOf),
  };
  // Concentration on a spell, a buff in play, and a condition.
  const effects: ActiveEffect[] = [
    {
      id: 'bench-bless',
      name: 'Bless',
      parts: [{ kind: 'rollDie', dice: '1d4', on: { rolls: ['attack', 'save'] } }],
      lasts: { minutes: 1, concentration: true },
      mine: true,
    },
    {
      id: 'bench-shield-of-faith',
      name: 'Shield of Faith',
      parts: [{ kind: 'acBonus', amount: 2 }],
      lasts: { minutes: 10, concentration: true },
    },
  ];
  caster.play.activeEffects = effects;
  caster.play.concentratingOn = { label: 'Bless' };
  caster.play.conditions = [{ id: 'Frightened' }];
  caster.play.slotsSpent = [1, 1, 0];

  const martial = build(
    registry,
    context,
    spellsFor,
    'Fighter',
    { str: 18, dex: 12, con: 16, int: 8, wis: 12, cha: 10 },
    ['Chain Mail', 'Shield', 'Longsword', 'Longbow'],
    dataTag,
  );
  martial.play.activeEffects = [effects[0] as ActiveEffect];
  martial.play.conditions = [{ id: 'Poisoned' }];
  martial.play.resources = [{ key: 'second-wind', used: 1 }];
  return { caster, martial };
}
