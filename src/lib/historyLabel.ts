/** Short human labels for character history snapshots. */
import type { CharacterDoc } from '@/engine/types';
import {
  addedSpellNames,
  bioFieldChanges,
  campaignLogChanges,
  campaignText,
  containerChanges,
  effectChanges,
  firstWithMore,
  humanKey,
  keptChanges,
  nameDiff,
  ownRuleChanges,
  RULE_NAMES,
  spellNames,
  variantRuleWords,
} from './docDiff';

function containersLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const c = containerChanges(prev, next);
  if (c.added.length > 0 && c.removed.length > 0)
    return `Containers: +${c.added[0]} −${c.removed[0]}`;
  if (c.added.length > 0) return `Added container ${firstWithMore(c.added)}`;
  if (c.removed.length > 0) return `Removed container ${firstWithMore(c.removed)}`;
  if (c.renamed.length > 0) return `Renamed container ${firstWithMore(c.renamed.map((r) => r.to))}`;
  const firstToggled = c.toggled[0];
  if (firstToggled !== undefined)
    return `${firstToggled.name} ${firstToggled.weightless ? 'weightless' : 'carried'}`;
  if (c.other.length > 0 || c.reordered) return 'Containers';
  return undefined;
}

function bioLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const { fields, other } = bioFieldChanges(prev, next);
  if (fields.length === 1 && !other) {
    const only = fields[0];
    if (only !== undefined) return `Bio: ${only.label}`;
  }
  if (fields.length > 0 || other) return 'Bio';
  return undefined;
}

function campaignLogLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const log = campaignLogChanges(prev, next);
  if (log.added.length > 0 && log.removed.length > 0)
    return `Campaign log: +${log.added[0]} −${log.removed[0]}`;
  if (log.added.length > 0) return `Added log: ${firstWithMore(log.added)}`;
  if (log.removed.length > 0) return `Removed log: ${firstWithMore(log.removed)}`;
  if (log.updated.length > 0) return `Updated log: ${firstWithMore(log.updated)}`;
  if (log.reordered) return 'Campaign log';
  return undefined;
}

function equipmentLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const nameOf = (e: CharacterDoc['equipment'][number]) => e.ref?.name ?? e.custom?.name ?? 'item';
  const { added, removed } = nameDiff(prev.equipment.map(nameOf), next.equipment.map(nameOf));
  if (added.length > 0 && removed.length > 0) return `Gear: +${added[0]} −${removed[0]}`;
  if (added.length > 0) return `Added ${firstWithMore(added)}`;
  if (removed.length > 0) return `Removed ${firstWithMore(removed)}`;
  // Same items — only qty/equipped/attuned/location changed.
  if (JSON.stringify(prev.equipment) !== JSON.stringify(next.equipment)) return 'Equipment';
  return undefined;
}

function spellsLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  if (JSON.stringify(prev.spellcasting) === JSON.stringify(next.spellcasting)) return undefined;
  const p = spellNames(prev);
  const n = spellNames(next);
  const prep = nameDiff(p.prepared, n.prepared);
  if (prep.added.length > 0) return `Prepared ${firstWithMore(prep.added)}`;
  if (prep.removed.length > 0) return `Unprepared ${firstWithMore(prep.removed)}`;
  const kn = nameDiff(p.known, n.known);
  if (kn.added.length > 0) return `Learned ${firstWithMore(kn.added)}`;
  if (kn.removed.length > 0) return `Unlearned ${firstWithMore(kn.removed)}`;
  return 'Spells';
}

function addedSpellsLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  if (JSON.stringify(prev.addedSpells ?? []) === JSON.stringify(next.addedSpells ?? [])) {
    return undefined;
  }
  const { added, removed } = addedSpellNames(prev, next);
  if (added.length > 0) return `Added ${firstWithMore(added)}`;
  if (removed.length > 0) return `Removed ${firstWithMore(removed)}`;
  return 'Spells';
}

function conditionsLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const ids = (doc: CharacterDoc) => doc.play.conditions.map((c) => c.id);
  const { added, removed } = nameDiff(ids(prev), ids(next));
  if (added.length > 0) return `${firstWithMore(added)} added`;
  if (removed.length > 0) return `${firstWithMore(removed)} removed`;
  // Same set of conditions — a level changed (e.g. Exhaustion 2 → 3). Without
  // this, a level bump is invisible (ids match here, and `otherPlayChanged`
  // strips conditions), so it would mislabel as "Edited".
  const prevLevel = new Map(prev.play.conditions.map((c) => [c.id, c.level]));
  for (const c of next.play.conditions) {
    if (c.level !== prevLevel.get(c.id)) return `${c.id} → ${c.level ?? 0}`;
  }
  // Or its effects were switched off or back on.
  const prevIgnored = new Map(prev.play.conditions.map((c) => [c.id, c.ignored === true]));
  for (const c of next.play.conditions) {
    if ((c.ignored === true) !== prevIgnored.get(c.id)) {
      return `${c.id} effects ${c.ignored === true ? 'off' : 'on'}`;
    }
  }
  return undefined;
}

function effectsLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const fx = effectChanges(prev, next);
  if (fx.added.length > 0) return `${firstWithMore(fx.added)} added`;
  if (fx.ended.length > 0) return `${firstWithMore(fx.ended)} ended`;
  if (fx.toggled.length > 0) return fx.toggled[0];
  if (fx.edited.length > 0) return `${firstWithMore(fx.edited)} changed`;
  return undefined;
}

/**
 * True when play state changed at all, ignoring what HP and conditions already
 * report and the `hpInitialized` bookkeeping flag the reader can't act on.
 *
 * Deliberately NOT a list of "everything playLabels doesn't name": such a list
 * has to be edited in lockstep with playLabels, and getting it wrong silently
 * hides changes. The caller pairs this with playLabels instead, so 'Play state'
 * fires exactly when something moved that nothing else managed to name.
 */
function playChanged(prev: CharacterDoc, next: CharacterDoc, effectsNamed: boolean): boolean {
  const strip = (play: CharacterDoc['play']): Record<string, unknown> => {
    const clone: Record<string, unknown> = { ...play };
    delete clone.currentHp;
    delete clone.conditions;
    delete clone.hpInitialized;
    // Effects already named need no "Play state", and none in play is the same
    // as none listed. A move the effects label cannot name (a reorder) still counts.
    const none = Array.isArray(clone.activeEffects) && clone.activeEffects.length === 0;
    if (effectsNamed || none) delete clone.activeEffects;
    return clone;
  };
  return JSON.stringify(strip(prev.play)) !== JSON.stringify(strip(next.play));
}

/** The first spell-slot level whose spent count moved, as a spent/regained label. */
function slotsLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const p = prev.play.slotsSpent;
  const n = next.play.slotsSpent;
  for (let i = 0; i < Math.max(p.length, n.length); i++) {
    const was = p[i] ?? 0;
    const now = n[i] ?? 0;
    if (was !== now) return `${now > was ? 'Spent' : 'Regained'} a level ${i + 1} slot`;
  }
  return undefined;
}

/** The lowest Mystic Arcanum level marked used or regained, as a label. */
function arcanumLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const p = prev.play.arcanumUsed ?? [];
  const n = next.play.arcanumUsed ?? [];
  const moved = [...new Set([...p, ...n])]
    .sort((a, b) => a - b)
    .find((level) => p.includes(level) !== n.includes(level));
  if (moved === undefined) return undefined;
  return `${n.includes(moved) ? 'Used' : 'Regained'} the level ${moved} arcanum`;
}

function hitDiceLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const p = prev.play.hitDiceSpent;
  const n = next.play.hitDiceSpent;
  for (const die of new Set([...Object.keys(p), ...Object.keys(n)])) {
    const was = p[die] ?? 0;
    const now = n[die] ?? 0;
    if (was !== now) return `${now > was ? 'Spent' : 'Regained'} a hit die (${die})`;
  }
  return undefined;
}

function resourcesLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const used = (doc: CharacterDoc) =>
    new Map(doc.play.resources.map((r) => [r.key, r.used] as const));
  const p = used(prev);
  const n = used(next);
  for (const key of new Set([...p.keys(), ...n.keys()])) {
    const was = p.get(key) ?? 0;
    const now = n.get(key) ?? 0;
    if (was !== now) {
      return now > was ? `Used ${humanKey(key)}` : `Restored ${humanKey(key)}`;
    }
  }
  return undefined;
}

function deathSavesLabel(prev: CharacterDoc, next: CharacterDoc): string | undefined {
  const p = prev.play.deathSaves;
  const n = next.play.deathSaves;
  if (p.success === n.success && p.fail === n.fail) return undefined;
  if (n.success === 0 && n.fail === 0) return 'Death saves cleared';
  if (n.fail > p.fail) return `Death save failed (${n.fail}/3)`;
  if (n.success > p.success) return `Death save succeeded (${n.success}/3)`;
  // A pip was un-ticked. Spell it out: "1/2" reads as "1 of 2", not 1 up 2 down.
  return `Death saves ${n.success} ok / ${n.fail} failed`;
}

/**
 * Specific labels for the play-state fields that change most often. These are
 * inferred from the diff, so they cover every caller; a named action (a rest, an
 * attack, a spell) passes an explicit label instead, since the diff alone can't
 * tell a Longsword swing from any other use of your action.
 */
function playLabels(prev: CharacterDoc, next: CharacterDoc): string[] {
  const out: string[] = [];
  const p = prev.play;
  const n = next.play;

  // Ordered by what a player scanning the drawer cares about. historyLabel keeps
  // only the first three and HistoryDrawer truncates, so expiring temp HP must
  // not crowd out the spell slot that went with it.
  const slots = slotsLabel(prev, next);
  if (slots !== undefined) out.push(slots);
  if (p.pactSlotsSpent !== n.pactSlotsSpent)
    out.push(n.pactSlotsSpent > p.pactSlotsSpent ? 'Spent a pact slot' : 'Regained a pact slot');
  const arcanum = arcanumLabel(prev, next);
  if (arcanum !== undefined) out.push(arcanum);

  const dice = hitDiceLabel(prev, next);
  if (dice !== undefined) out.push(dice);
  const res = resourcesLabel(prev, next);
  if (res !== undefined) out.push(res);

  const death = deathSavesLabel(prev, next);
  if (death !== undefined) out.push(death);

  if (p.concentratingOn?.label !== n.concentratingOn?.label)
    out.push(
      n.concentratingOn !== undefined
        ? `Concentrating on ${n.concentratingOn.label}`
        : 'Concentration ended',
    );

  if (p.inspiration !== n.inspiration)
    out.push(n.inspiration ? 'Inspiration gained' : 'Inspiration used');

  if (p.tempHp !== n.tempHp)
    out.push(n.tempHp > p.tempHp ? `+${n.tempHp - p.tempHp} temp HP` : `Temp HP → ${n.tempHp}`);
  if (JSON.stringify(p.currency) !== JSON.stringify(n.currency)) out.push('Currency');
  if (p.xp !== n.xp) out.push(`XP → ${n.xp}`);

  // Turn economy. Clearing slices is NOT inferred as "New turn": un-ticking a
  // used pip and pressing New turn produce identical diffs, so the New turn
  // button labels itself and anything reaching here is an undo.
  const pt = p.turn ?? { action: false, bonus: false, reaction: false };
  const nt = n.turn ?? { action: false, bonus: false, reaction: false };
  if (JSON.stringify(pt) !== JSON.stringify(nt)) {
    const slices = ['action', 'bonus', 'reaction'] as const;
    const spent = slices.filter((k) => nt[k] && !pt[k]);
    const freed = slices.filter((k) => pt[k] && !nt[k]);
    // An effect's own box (Haste action) by its name.
    const extraSpent = (nt.extra ?? []).filter((x) => !(pt.extra ?? []).includes(x));
    const extraFreed = (pt.extra ?? []).filter((x) => !(nt.extra ?? []).includes(x));
    const used = [...spent, ...extraSpent];
    const freedAll = [...freed, ...extraFreed];
    if (used.length > 0) out.push(`Used ${used.join(' + ')}`);
    else if (freedAll.length > 0) out.push(`Freed ${freedAll.join(' + ')}`);
  }

  return out;
}

export function historyLabel(prev: CharacterDoc | undefined, next: CharacterDoc): string {
  if (prev === undefined) return 'Snapshot';
  const labels: string[] = [];

  if (prev.name !== next.name) labels.push(`Renamed to ${next.name}`);
  const prevCampaign = campaignText(prev);
  const nextCampaign = campaignText(next);
  if (prevCampaign !== nextCampaign)
    labels.push(nextCampaign !== '' ? `Campaign: ${nextCampaign}` : 'Campaign cleared');
  if ((prev.pinned === true) !== (next.pinned === true))
    labels.push(next.pinned === true ? 'Pinned' : 'Unpinned');
  if (prev.rulesVersion !== next.rulesVersion) labels.push(`Rules → ${next.rulesVersion}`);

  // Classes: level changes / additions / removals / subclass
  const prevByUid = new Map(prev.classes.map((c) => [`${c.ref.name}|${c.ref.source}`, c]));
  for (const c of next.classes) {
    const uid = `${c.ref.name}|${c.ref.source}`;
    const p = prevByUid.get(uid);
    if (p === undefined) labels.push(`Added ${c.ref.name}`);
    else {
      if (p.levels !== c.levels)
        labels.push(
          c.levels > p.levels
            ? `Level up: ${c.ref.name} ${c.levels}`
            : `${c.ref.name} → ${c.levels}`,
        );
      if (p.subclass?.name !== c.subclass?.name)
        labels.push(c.subclass !== undefined ? `Subclass: ${c.subclass.name}` : 'Subclass cleared');
      prevByUid.delete(uid);
    }
  }
  for (const [, p] of prevByUid) labels.push(`Removed ${p.ref.name}`);

  if (prev.race?.name !== next.race?.name) labels.push(`Race: ${next.race?.name ?? 'none'}`);
  if (prev.subrace?.name !== next.subrace?.name)
    labels.push(`Subrace: ${next.subrace?.name ?? 'none'}`);
  if (prev.background?.name !== next.background?.name)
    labels.push(`Background: ${next.background?.name ?? 'none'}`);
  for (const c of ownRuleChanges(prev, next)) labels.push(`${RULE_NAMES[c.id]}: ${c.to}`);
  if (variantRuleWords(prev) !== variantRuleWords(next))
    labels.push(`Optional class features: ${variantRuleWords(next)}`);

  if (JSON.stringify(prev.abilities) !== JSON.stringify(next.abilities))
    labels.push('Ability scores');
  if (Object.keys(prev.choices).length !== Object.keys(next.choices).length) labels.push('Choices');
  else if (JSON.stringify(prev.choices) !== JSON.stringify(next.choices)) labels.push('Choices');

  const eq = equipmentLabel(prev, next);
  if (eq !== undefined) labels.push(eq);
  const cont = containersLabel(prev, next);
  if (cont !== undefined) labels.push(cont);
  const sp = spellsLabel(prev, next);
  if (sp !== undefined) labels.push(sp);
  const addedSp = addedSpellsLabel(prev, next);
  if (addedSp !== undefined) labels.push(addedSp);

  if (JSON.stringify(prev.overrides) !== JSON.stringify(next.overrides)) labels.push('Overrides');
  if (JSON.stringify(prev.customEffects) !== JSON.stringify(next.customEffects))
    labels.push('Modifiers');
  if (prev.notes !== next.notes) labels.push('Notes');
  const bio = bioLabel(prev, next);
  if (bio !== undefined) labels.push(bio);
  const log = campaignLogLabel(prev, next);
  if (log !== undefined) labels.push(log);

  // Play state: most frequent, so it stays the most specific.
  if (prev.play.currentHp !== next.play.currentHp)
    labels.push(`HP ${prev.play.currentHp}→${next.play.currentHp}`);
  const cond = conditionsLabel(prev, next);
  if (cond !== undefined) labels.push(cond);
  const fx = effectsLabel(prev, next);
  if (fx !== undefined) labels.push(fx);
  const kept = keptChanges(prev, next);
  if (kept.kept.length > 0) labels.push(`Kept ${firstWithMore(kept.kept)}`);
  else if (kept.again.length > 0) labels.push(`Kept ${firstWithMore(kept.again)} again`);
  if (kept.forgot.length > 0) labels.push(`Forgot ${firstWithMore(kept.forgot)}`);
  const named = playLabels(prev, next);
  labels.push(...named);
  // Something moved that nothing above could name: still better than 'Edited'.
  if (named.length === 0 && playChanged(prev, next, fx !== undefined)) labels.push('Play state');

  if (labels.length === 0) return 'Edited';
  return labels.slice(0, 3).join(' · ') + (labels.length > 3 ? ' · …' : '');
}
