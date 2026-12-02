import { describe, expect, it } from 'vitest';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { historyLabel } from './historyLabel';

const base = (): CharacterDoc => {
  const d = newCharacterDoc('c', 'Hero', 't');
  d.classes = [{ ref: { name: 'Wizard', source: 'PHB' }, levels: 1, hp: ['avg'] }];
  return d;
};

describe('historyLabel', () => {
  it('labels the first snapshot', () => {
    expect(historyLabel(undefined, base())).toBe('Snapshot');
  });

  it('labels a rename', () => {
    const next = base();
    next.name = 'Gandalf';
    expect(historyLabel(base(), next)).toBe('Renamed to Gandalf');
  });

  it('labels a level up and an added/removed class', () => {
    const up = base();
    up.classes[0] = { ...up.classes[0], levels: 2 } as CharacterDoc['classes'][number];
    expect(historyLabel(base(), up)).toBe('Level up: Wizard 2');

    const added = base();
    added.classes.push({ ref: { name: 'Cleric', source: 'PHB' }, levels: 1, hp: ['avg'] });
    expect(historyLabel(base(), added)).toBe('Added Cleric');

    expect(historyLabel(added, base())).toBe('Removed Cleric');
  });

  it("names the character's rule for one-use dice", () => {
    const before = base();
    before.oneUseDice = 'before';
    expect(historyLabel(base(), before)).toBe('One-use dice: before the roll');
    expect(historyLabel(before, base())).toBe('One-use dice: as in Settings');
  });

  it("names the character's own table rules and HP each level, absent as Settings", () => {
    const own = base();
    own.hpMethod = 'average';
    expect(historyLabel(base(), own)).toBe('HP each level: the fixed amount');
    expect(historyLabel(own, base())).toBe('HP each level: as in Settings');
    const crit = base();
    crit.tableRules = { critDamage: 'doubleTotal' };
    expect(historyLabel(base(), crit)).toBe('Critical hits: double the total');
    expect(historyLabel(crit, base())).toBe('Critical hits: as in Settings');
  });

  it('names the optional class features rule', () => {
    const on = base();
    on.optionalClassFeatures = true;
    expect(historyLabel(base(), on)).toBe('Optional class features: on');
    expect(historyLabel(on, base())).toBe('Optional class features: off');
  });

  it('labels an HP change specifically', () => {
    const next = base();
    next.play.currentHp = 3;
    const prev = base();
    prev.play.currentHp = 8;
    expect(historyLabel(prev, next)).toBe('HP 8→3');
  });

  it('names equipment added and removed', () => {
    const withSword = base();
    withSword.equipment = [
      {
        id: 'e1',
        ref: { name: 'Longsword', source: 'PHB' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    expect(historyLabel(base(), withSword)).toBe('Added Longsword');
    expect(historyLabel(withSword, base())).toBe('Removed Longsword');
  });

  it('names a prepared spell change', () => {
    const prepared = base();
    prepared.spellcasting = {
      Wizard: { known: [], prepared: [{ name: 'Bless', source: 'PHB' }] },
    };
    expect(historyLabel(base(), prepared)).toBe('Prepared Bless');
    expect(historyLabel(prepared, base())).toBe('Unprepared Bless');
  });

  it('names a condition added or removed', () => {
    const poisoned = base();
    poisoned.play.conditions = [{ id: 'Poisoned' }];
    expect(historyLabel(base(), poisoned)).toBe('Poisoned added');
    expect(historyLabel(poisoned, base())).toBe('Poisoned removed');
  });

  it('names a condition level change (Exhaustion 2 → 3)', () => {
    const two = base();
    two.play.conditions = [{ id: 'Exhaustion', level: 2 }];
    const three = base();
    three.play.conditions = [{ id: 'Exhaustion', level: 3 }];
    expect(historyLabel(two, three)).toBe('Exhaustion → 3');
  });

  it("names a condition's effects switched off and back on", () => {
    const on = base();
    on.play.conditions = [{ id: 'Poisoned' }];
    const off = base();
    off.play.conditions = [{ id: 'Poisoned', ignored: true }];
    expect(historyLabel(on, off)).toBe('Poisoned effects off');
    expect(historyLabel(off, on)).toBe('Poisoned effects on');
  });

  it('names an effect added, ended, switched off and changed', () => {
    const bless = { id: 'b1', name: 'Bless', parts: [] };
    const blessed = base();
    blessed.play.activeEffects = [bless];
    const off = base();
    off.play.activeEffects = [{ ...bless, off: true }];
    const longer = base();
    longer.play.activeEffects = [{ ...bless, turnsLeft: 3 }];
    expect(historyLabel(base(), blessed)).toBe('Bless added');
    expect(historyLabel(blessed, base())).toBe('Bless ended');
    expect(historyLabel(blessed, off)).toBe('Bless off');
    expect(historyLabel(off, blessed)).toBe('Bless on');
    expect(historyLabel(blessed, longer)).toBe('Bless changed');
  });

  it('names an effect described and kept, kept again, and forgotten', () => {
    const ember = { id: 'k1', name: 'Ember blessing', parts: [] };
    const kept = base();
    kept.keptEffects = [ember];
    const again = base();
    again.keptEffects = [{ ...ember, tempHp: 5 }];
    expect(historyLabel(base(), kept)).toBe('Kept Ember blessing');
    expect(historyLabel(kept, again)).toBe('Kept Ember blessing again');
    expect(historyLabel(kept, base())).toBe('Forgot Ember blessing');
  });

  it('still says Play state when effects only change order', () => {
    const a = { id: 'a', name: 'Bless', parts: [] };
    const b = { id: 'b', name: 'Haste', parts: [] };
    const ab = base();
    ab.play.activeEffects = [a, b];
    const ba = base();
    ba.play.activeEffects = [b, a];
    expect(historyLabel(ab, ba)).toBe('Play state');
  });

  it('labels nothing when none in play becomes an empty list', () => {
    const empty = base();
    empty.play.activeEffects = [];
    expect(historyLabel(base(), empty)).toBe('Edited');
  });

  it('names an equipment swap and a learned spell', () => {
    const withDagger = base();
    withDagger.equipment = [
      { id: 'e1', ref: { name: 'Dagger', source: 'PHB' }, qty: 1, equipped: true, attuned: false },
    ];
    const withSword = base();
    withSword.equipment = [
      {
        id: 'e1',
        ref: { name: 'Longsword', source: 'PHB' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    expect(historyLabel(withDagger, withSword)).toBe('Gear: +Longsword −Dagger');

    const learned = base();
    learned.spellcasting = {
      Wizard: { known: [{ name: 'Fireball', source: 'PHB' }], prepared: [] },
    };
    expect(historyLabel(base(), learned)).toBe('Learned Fireball');
  });

  it('falls back to Edited when nothing recognizable changed', () => {
    // structuredClone-equal docs → no labels
    const prev = base();
    expect(historyLabel(prev, base())).toBe('Edited');
  });

  it('names spell slots, pact slots and hit dice instead of "Play state"', () => {
    const spent = base();
    spent.play.slotsSpent = [0, 1, 0];
    expect(historyLabel(base(), spent)).toBe('Spent a level 2 slot');
    expect(historyLabel(spent, base())).toBe('Regained a level 2 slot');

    const pact = base();
    pact.play.pactSlotsSpent = 1;
    expect(historyLabel(base(), pact)).toBe('Spent a pact slot');

    const arcanum = base();
    arcanum.play.arcanumUsed = [7];
    expect(historyLabel(base(), arcanum)).toBe('Used the level 7 arcanum');
    expect(historyLabel(arcanum, base())).toBe('Regained the level 7 arcanum');

    const die = base();
    die.play.hitDiceSpent = { d6: 1 };
    expect(historyLabel(base(), die)).toBe('Spent a hit die (d6)');
    expect(historyLabel(die, base())).toBe('Regained a hit die (d6)');
  });

  it('names resource use with a readable key', () => {
    const used = base();
    used.play.resources = [{ key: 'relentless-endurance', used: 1 }];
    expect(historyLabel(base(), used)).toBe('Used relentless endurance');
    expect(historyLabel(used, base())).toBe('Restored relentless endurance');
  });

  it('names death saves, concentration and inspiration', () => {
    const failed = base();
    failed.play.deathSaves = { success: 0, fail: 2 };
    expect(historyLabel(base(), failed)).toBe('Death save failed (2/3)');

    const saved = base();
    saved.play.deathSaves = { success: 1, fail: 0 };
    expect(historyLabel(base(), saved)).toBe('Death save succeeded (1/3)');
    expect(historyLabel(saved, base())).toBe('Death saves cleared');

    const conc = base();
    conc.play.concentratingOn = { label: 'Bless' };
    expect(historyLabel(base(), conc)).toBe('Concentrating on Bless');
    expect(historyLabel(conc, base())).toBe('Concentration ended');

    const insp = base();
    insp.play.inspiration = true;
    expect(historyLabel(base(), insp)).toBe('Inspiration gained');
    expect(historyLabel(insp, base())).toBe('Inspiration used');
  });

  it('names the slice of the turn spent', () => {
    const acted = base();
    acted.play.turn = { action: true, bonus: false, reaction: false };
    expect(historyLabel(base(), acted)).toBe('Used action');

    const both = base();
    both.play.turn = { action: true, bonus: true, reaction: false };
    expect(historyLabel(base(), both)).toBe('Used action + bonus');
  });

  it('calls a cleared turn an undo, because New turn labels itself', () => {
    // Un-ticking a used pip and pressing New turn produce identical diffs, so
    // guessing "New turn" here would mislabel the far commoner undo. The
    // New turn button passes its own label instead (see PlayTab).
    const acted = base();
    acted.play.turn = { action: true, bonus: false, reaction: false };
    const both = base();
    both.play.turn = { action: true, bonus: true, reaction: false };
    const fresh = base();
    fresh.play.turn = { action: false, bonus: false, reaction: false };

    expect(historyLabel(acted, fresh)).toBe('Freed action');
    expect(historyLabel(both, fresh)).toBe('Freed action + bonus');
  });

  it("names an effect's box by its own name", () => {
    const fresh = base();
    fresh.play.turn = { action: false, bonus: false, reaction: false };
    const hasted = base();
    hasted.play.turn = { action: true, bonus: false, reaction: false, extra: ['Haste action'] };
    expect(historyLabel(fresh, hasted)).toBe('Used action + Haste action');
    expect(historyLabel(hasted, fresh)).toBe('Freed action + Haste action');
  });

  it('falls back to "Play state" only when nothing else named the change', () => {
    // A resource row appearing with used: 0 moves play state but matches no
    // specific label. 'Play state' is vague, but it beats 'Edited', which
    // implies the change was somewhere else entirely.
    const next = base();
    next.play.resources = [{ key: 'rage', used: 0 }];
    expect(historyLabel(base(), next)).toBe('Play state');
  });

  it('never surfaces the hpInitialized bookkeeping flag', () => {
    const next = base();
    next.play.hpInitialized = !(base().play.hpInitialized ?? false);
    expect(historyLabel(base(), next)).toBe('Edited');
  });

  it('leads with the pick a player scans for, not expiring temp HP', () => {
    const prev = base();
    prev.play.tempHp = 4;
    const next = base();
    next.play.tempHp = 0;
    next.play.slotsSpent = [1];
    next.play.hitDiceSpent = { d6: 1 };
    // Only three labels survive the cap, and the drawer truncates to roughly
    // one, so temp HP must not crowd out the slot and die that went with it.
    expect(historyLabel(prev, next)).toBe(
      'Spent a level 1 slot · Spent a hit die (d6) · Temp HP → 0',
    );
  });

  it('caps at three labels with an ellipsis', () => {
    const next = base();
    next.name = 'X';
    next.rulesVersion = '2024';
    next.notes = 'hi';
    next.play.currentHp = 5;
    const label = historyLabel(base(), next);
    expect(label.endsWith(' · …')).toBe(true);
    expect(label.split(' · ')).toHaveLength(4); // 3 labels + the ellipsis token
  });

  it('labels a spell added outside the build, and one taken off', () => {
    const added = base();
    added.addedSpells = [
      { spell: { name: 'Fire Bolt', source: 'PHB' }, ability: 'int', uses: 'will' },
    ];
    expect(historyLabel(base(), added)).toBe('Added Fire Bolt');
    expect(historyLabel(added, base())).toBe('Removed Fire Bolt');
  });

  it('labels campaign and pinned metadata edits', () => {
    const withCampaign = base();
    withCampaign.campaign = 'Curse of Strahd';
    expect(historyLabel(base(), withCampaign)).toBe('Campaign: Curse of Strahd');
    expect(historyLabel(withCampaign, base())).toBe('Campaign cleared');

    const pinned = base();
    pinned.pinned = true;
    expect(historyLabel(base(), pinned)).toBe('Pinned');
    expect(historyLabel(pinned, base())).toBe('Unpinned');

    const emptyMeta = base();
    emptyMeta.pinned = false;
    emptyMeta.campaign = '   ';
    expect(historyLabel(base(), emptyMeta)).toBe('Edited');
  });

  it('labels bio edits per field or collectively', () => {
    const oneField = base();
    oneField.bio = { backstory: 'Born in Barovia' };
    expect(historyLabel(base(), oneField)).toBe('Bio: Backstory');
    expect(historyLabel(oneField, base())).toBe('Bio: Backstory');

    const multiField = base();
    multiField.bio = { appearance: 'Tall', ideals: 'Justice' };
    expect(historyLabel(base(), multiField)).toBe('Bio');

    const blankBio = base();
    blankBio.bio = { appearance: '  ' };
    expect(historyLabel(base(), blankBio)).toBe('Edited');
  });

  it('labels campaign log additions, updates, removals, swaps, and reorders', () => {
    const s1 = { id: 'l1', kind: 'session' as const, title: 'Session 1', createdAt: '2026-01-01' };
    const npc = { id: 'l2', kind: 'npc' as const, title: 'Ismark', createdAt: '2026-01-02' };

    const one = base();
    one.campaignLog = [s1];
    expect(historyLabel(base(), one)).toBe('Added log: Session 1');
    expect(historyLabel(one, base())).toBe('Removed log: Session 1');

    const edited = base();
    edited.campaignLog = [{ ...s1, body: 'Met Strahd' }];
    expect(historyLabel(one, edited)).toBe('Updated log: Session 1');

    const other = base();
    other.campaignLog = [npc];
    expect(historyLabel(one, other)).toBe('Campaign log: +Ismark −Session 1');

    const two = base();
    two.campaignLog = [s1, npc];
    const swapped = base();
    swapped.campaignLog = [npc, s1];
    expect(historyLabel(two, swapped)).toBe('Campaign log');

    const empty = base();
    empty.campaignLog = [];
    expect(historyLabel(base(), empty)).toBe('Edited');
  });

  it('labels container additions, removals, renames, weightless toggles, and reorders', () => {
    const bag = { id: 'c1', name: 'Bag of Holding', weightless: true };
    const pouch = { id: 'c2', name: 'Belt Pouch', weightless: false };

    const withBag = base();
    withBag.containers = [bag];
    expect(historyLabel(base(), withBag)).toBe('Added container Bag of Holding');
    expect(historyLabel(withBag, base())).toBe('Removed container Bag of Holding');

    const withPouch = base();
    withPouch.containers = [pouch];
    expect(historyLabel(withBag, withPouch)).toBe('Containers: +Belt Pouch −Bag of Holding');

    const renamed = base();
    renamed.containers = [{ ...bag, name: 'Handy Haversack' }];
    expect(historyLabel(withBag, renamed)).toBe('Renamed container Handy Haversack');

    const carried = base();
    carried.containers = [{ ...bag, weightless: false }];
    expect(historyLabel(withBag, carried)).toBe('Bag of Holding carried');
    expect(historyLabel(carried, withBag)).toBe('Bag of Holding weightless');

    const both = base();
    both.containers = [bag, pouch];
    const reordered = base();
    reordered.containers = [pouch, bag];
    expect(historyLabel(both, reordered)).toBe('Containers');

    const empty = base();
    empty.containers = [];
    expect(historyLabel(base(), empty)).toBe('Edited');
  });
});
