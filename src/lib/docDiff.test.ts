import { describe, expect, it } from 'vitest';
import { setHomebrewSourceNames } from '@/data5e/sourceNames';
import { type CharacterDoc, newCharacterDoc } from '@/engine/types';
import { contentKey, sameContent } from './contentKey';
import { burstKey, type DocChange, diffDocs, summarizeChanges } from './docDiff';

const base = (): CharacterDoc => newCharacterDoc('c1', 'Bo', 'tag');
/** A copy of the base document with `edit` applied. */
const edited = (edit: (doc: CharacterDoc) => void): CharacterDoc => {
  const doc = base();
  edit(doc);
  return doc;
};
const lines = (from: CharacterDoc, to: CharacterDoc) => diffDocs(from, to).map((c) => c.line);
const wizard = (levels: number, subclass?: string): CharacterDoc['classes'][number] => ({
  ref: { name: 'Wizard', source: 'PHB' },
  subclass: subclass === undefined ? undefined : { name: subclass, source: 'PHB' },
  levels,
  hp: Array.from({ length: levels }, () => 'avg' as const),
});

describe('diffDocs', () => {
  it('finds nothing between identical characters', () => {
    expect(diffDocs(base(), base())).toEqual([]);
  });

  it('ignores bookkeeping the player never sees', () => {
    const to = edited((d) => {
      d.updatedAt = '2030-01-01T00:00:00.000Z';
      d.createdAt = '2000-01-01T00:00:00.000Z';
      d.schemaVersion = 999;
      d.homebrewDeps = ['x'];
    });
    expect(diffDocs(base(), to)).toEqual([]);
    expect(sameContent(base(), to)).toBe(true);
  });

  it("ignores a stored row's revision, which older builds left in snapshots", () => {
    // REL-007: the repository strips it from reads, but a history row or
    // export written before that can carry one.
    const to = { ...base(), revision: 'r1' } as CharacterDoc;
    expect(diffDocs(base(), to)).toEqual([]);
    expect(sameContent(base(), to)).toBe(true);
  });

  it('treats a missing turn tracker as its default', () => {
    const old = edited((d) => {
      delete d.play.turn;
    });
    const fresh = edited((d) => {
      d.play.turn = { action: false, bonus: false, reaction: false };
    });
    expect(diffDocs(old, fresh)).toEqual([]);
    expect(sameContent(old, fresh)).toBe(true);
  });

  it('tells a chosen fixed amount for HP apart from following Settings, which may say roll', () => {
    const own = edited((d) => {
      d.hpMethod = 'average';
    });
    const changes = diffDocs(base(), own);
    expect(changes.map((c) => c.line)).toEqual([
      'HP each level: as in Settings → the fixed amount',
    ]);
    expect(changes.every((c) => c.kind === 'hpRule' && c.structural)).toBe(true);
    expect(sameContent(base(), own)).toBe(false);
    expect(
      lines(
        own,
        edited((d) => void (d.hpMethod = 'rolledAtLeastAverage')),
      ),
    ).toEqual(['HP each level: the fixed amount → rolled, at least the fixed amount']);
    // A character with no HP rule of its own keys as it always did, so the
    // save journal still recognises rows hashed by the app before this one.
    expect(contentKey(base())).toContain('"hpMethod":"average"');
  });

  it("names each of a character's own table rules, and reads none as absent", () => {
    const own = edited((d) => {
      d.tableRules = { critDamage: 'maxPlusRoll', restLength: 'gritty' };
    });
    const changes = diffDocs(base(), own);
    expect(changes.map((c) => c.line)).toEqual([
      'Critical hits: as in Settings → max the dice, then roll',
      'Rest length: as in Settings → gritty',
    ]);
    expect(changes.every((c) => c.kind === 'tableRule' && c.structural)).toBe(true);
    expect(
      lines(
        own,
        edited((d) => void (d.tableRules = { restLength: 'gritty' })),
      ),
    ).toEqual(['Critical hits: max the dice, then roll → as in Settings']);
    const none = edited((d) => {
      d.tableRules = {};
    });
    expect(diffDocs(base(), none)).toEqual([]);
    expect(contentKey(none)).toBe(contentKey(base()));
    // An import can hold null there: it hashes as it is, and diffs, without throwing.
    const unread = edited((d) => {
      (d as { tableRules: unknown }).tableRules = null;
    });
    expect(contentKey(unread)).toContain('"tableRules":null');
    expect(() => diffDocs(base(), unread)).not.toThrow();
  });

  it('treats no effect box used as none listed, in any order', () => {
    const none = edited((d) => {
      d.play.turn = { action: true, bonus: false, reaction: false };
    });
    const empty = edited((d) => {
      d.play.turn = { action: true, bonus: false, reaction: false, extra: [] };
    });
    expect(sameContent(none, empty)).toBe(true);
    const two = edited((d) => {
      d.play.turn = { action: true, bonus: false, reaction: false, extra: ['A', 'B'] };
    });
    const swapped = edited((d) => {
      d.play.turn = { action: true, bonus: false, reaction: false, extra: ['B', 'A'] };
    });
    expect(sameContent(two, swapped)).toBe(true);
    expect(sameContent(none, two)).toBe(false);
  });

  it('treats zero-valued play entries as absent', () => {
    // Ticking a pip and unticking it leaves {used: 0} where there was nothing.
    const touched = edited((d) => {
      d.play.resources = [{ key: 'rage', used: 0 }];
      d.play.hitDiceSpent = { d8: 0 };
      d.play.slotsSpent = [0, 0];
      d.play.conditions = [{ id: 'exhaustion', level: 0 }];
    });
    const untouched = edited((d) => {
      d.play.conditions = [{ id: 'exhaustion' }];
    });
    expect(diffDocs(untouched, touched)).toEqual([]);
    expect(sameContent(untouched, touched)).toBe(true);
  });

  it('keeps whether HP still follows the maximum', () => {
    const following = edited((d) => {
      d.play.hpInitialized = false;
    });
    const settled = edited((d) => {
      d.play.hpInitialized = true;
    });
    expect(sameContent(following, settled)).toBe(false);
  });

  it('is not fooled by key order', () => {
    const reordered = base();
    const { str, ...rest } = reordered.abilities.base;
    reordered.abilities.base = { ...rest, str };
    expect(sameContent(base(), reordered)).toBe(true);
  });

  it('describes play-state changes as from and to', () => {
    const from = edited((d) => {
      d.play.currentHp = 12;
      d.play.slotsSpent = [2];
      d.play.conditions = [{ id: 'prone' }, { id: 'exhaustion', level: 2 }];
    });
    const to = edited((d) => {
      d.play.currentHp = 20;
      d.play.tempHp = 5;
      d.play.slotsSpent = [0];
      d.play.conditions = [{ id: 'poisoned' }, { id: 'exhaustion', level: 3 }];
      d.play.hitDiceSpent = { d8: 1 };
      d.play.resources = [{ key: 'arcane-recovery', used: 1 }];
      d.play.deathSaves = { success: 1, fail: 2 };
      d.play.concentratingOn = { label: 'Bless' };
      d.play.inspiration = true;
      d.play.currency.gp = 25;
      d.play.xp = 900;
      d.play.turn = { action: true, bonus: false, reaction: true };
    });
    expect(lines(from, to)).toEqual([
      'HP 12 → 20',
      'Temp HP 0 → 5',
      'Conditions: +poisoned, −prone',
      'exhaustion 2 → 3',
      'Level 1 slots spent 2 → 0',
      'Hit dice (d8) spent 0 → 1',
      'arcane recovery used 0 → 1',
      'Death saves none → 1 success, 2 failures',
      'Concentrating: none → Bless',
      'Inspiration no → yes',
      'GP 0 → 25',
      'XP 0 → 900',
      'Turn: fresh → action + reaction used',
    ]);
  });

  it("describes a foretelling pool's numbers as from and to, none when absent", () => {
    const from = edited((d) => {
      d.play.foretold = { portent: [17, 4] };
    });
    const to = edited((d) => {
      d.play.foretold = { portent: [4] };
    });
    expect(lines(from, to)).toEqual(['portent foretold 17, 4 → 4']);
    expect(lines(to, base())).toEqual(['portent foretold 4 → none']);
    expect(lines(base(), from)).toEqual(['portent foretold none → 17, 4']);
    expect(lines(from, from)).toEqual([]);
  });

  it("describes a condition's effects switched off", () => {
    const from = edited((d) => {
      d.play.conditions = [{ id: 'Poisoned' }];
    });
    const to = edited((d) => {
      d.play.conditions = [{ id: 'Poisoned', ignored: true }];
    });
    expect(lines(from, to)).toEqual(['Poisoned effects off']);
    expect(lines(to, from)).toEqual(['Poisoned effects on']);
  });

  it('matches gear by entry, so a quantity change is not an add and a remove', () => {
    const arrows = { id: 'e1', ref: { name: 'Arrow', source: 'PHB' }, qty: 20 };
    const from = edited((d) => {
      d.equipment = [
        { ...arrows, equipped: false, attuned: false },
        {
          id: 'e2',
          ref: { name: 'Longsword', source: 'PHB' },
          qty: 1,
          equipped: true,
          attuned: false,
        },
      ];
    });
    const to = edited((d) => {
      d.equipment = [
        { ...arrows, qty: 14, equipped: false, attuned: false },
        { id: 'e3', custom: { name: 'Shield' }, qty: 1, equipped: true, attuned: false },
      ];
    });
    expect(lines(from, to)).toEqual(['Gear: +Shield, −Longsword', 'Arrow ×20 → ×14']);
  });

  it('names prepared and known spells that moved', () => {
    const ref = (name: string) => ({ name, source: 'PHB' });
    const from = edited((d) => {
      d.spellcasting = { 'Cleric|PHB': { known: [], prepared: [ref('Shield of Faith')] } };
    });
    const to = edited((d) => {
      d.spellcasting = {
        'Cleric|PHB': { known: [ref('Sacred Flame')], prepared: [ref('Bless')] },
      };
    });
    expect(lines(from, to)).toEqual(['Prepared: +Bless, −Shield of Faith', 'Known: +Sacred Flame']);
  });

  it('marks class, level, subclass and species changes as structural', () => {
    const from = edited((d) => {
      d.classes = [wizard(5, 'School of Evocation')];
      d.race = { name: 'Elf', source: 'PHB' };
    });
    const to = edited((d) => {
      d.classes = [wizard(4)];
      d.race = { name: 'Human', source: 'PHB' };
    });
    const changes = diffDocs(from, to);
    expect(changes.map((c) => c.line)).toEqual([
      'Wizard 5 → 4',
      'Wizard subclass: School of Evocation → none',
      'Species: Elf → Human',
    ]);
    expect(changes.every((c) => c.structural)).toBe(true);
  });

  it("names a character's own rule for one-use dice, apart from following Settings", () => {
    const own = edited((d) => {
      d.oneUseDice = 'before';
    });
    const changes = diffDocs(base(), own);
    expect(changes.map((c) => c.line)).toEqual(['One-use dice: as in Settings → before the roll']);
    expect(changes.every((c) => c.kind === 'diceRule' && c.structural)).toBe(true);
    // An explicit "after" is a choice of its own: Settings may say before.
    const after = edited((d) => {
      d.oneUseDice = 'after';
    });
    expect(lines(own, after)).toEqual(['One-use dice: before the roll → after the roll']);
    expect(lines(after, base())).toEqual(['One-use dice: after the roll → as in Settings']);
    expect(sameContent(after, base())).toBe(false);
  });

  it('names the optional class features rule, reading an explicit off as absent', () => {
    const on = edited((d) => {
      d.optionalClassFeatures = true;
    });
    const changes = diffDocs(base(), on);
    expect(changes.map((c) => c.line)).toEqual(['Optional class features: off → on']);
    expect(changes.every((c) => c.kind === 'variantRule' && c.structural)).toBe(true);
    expect(lines(on, base())).toEqual(['Optional class features: on → off']);
    const off = edited((d) => {
      d.optionalClassFeatures = false;
    });
    expect(lines(base(), off)).toEqual([]);
    expect(sameContent(off, base())).toBe(true);
  });

  it('shows the source when only the edition of a species changed', () => {
    const from = edited((d) => {
      d.race = { name: 'Elf', source: 'PHB' };
    });
    const to = edited((d) => {
      d.race = { name: 'Elf', source: 'XPHB' };
    });
    expect(lines(from, to)).toEqual(['Species: Elf (PHB) → Elf (XPHB)']);
  });

  it("says a character's book list was turned on or off, not every book on it", () => {
    // An empty list means no restriction, so turning one on writes every
    // allowed book at once: "+PHB, +XGE, +TCE +79 more" says nothing useful.
    const many = Array.from({ length: 82 }, (_, i) => `B${String(i)}`);
    const limited = edited((d) => {
      d.allowedSources = many;
    });
    expect(lines(base(), limited)).toEqual(['Sources: limited to 82 books']);
    expect(lines(limited, base())).toEqual(['Sources: book restriction removed']);
    const one = edited((d) => {
      d.allowedSources = ['PHB'];
    });
    expect(lines(base(), one)).toEqual(['Sources: limited to 1 book']);
    // Editing a list that stays on still names what moved.
    const two = edited((d) => {
      d.allowedSources = ['PHB', 'XGE'];
    });
    expect(lines(one, two)).toEqual(['Sources: +XGE']);
  });

  it('reads a book list the way the pickers do', () => {
    // A respelling is not a swap, and junk entries count for nothing.
    const typed = edited((d) => {
      d.allowedSources = ['phb', 7 as unknown as string];
    });
    const fixed = edited((d) => {
      d.allowedSources = ['PHB', 'XGE'];
    });
    expect(lines(typed, fixed)).toEqual(['Sources: +XGE']);
    const junk = edited((d) => {
      d.allowedSources = [7 as unknown as string, ''];
    });
    expect(lines(junk, fixed)).toEqual(['Sources: limited to 2 books']);
  });

  it("names each collection a character's switches move, by its name (ADR-002, U11)", () => {
    setHomebrewSourceNames(
      new Map([
        ['MyChanges', 'Changes to the books'],
        ['KIB', "Kibbles' Compendium"],
      ]),
    );
    try {
      const off = edited((d) => {
        d.sourceSwitches = { off: ['MyChanges'] };
      });
      expect(diffDocs(base(), off)).toEqual([
        { kind: 'sources', line: 'Collections: Changes to the books off', structural: false },
      ]);
      expect(lines(off, base())).toEqual(['Collections: Changes to the books as this device']);
      // Off wins, as in the pickers: a source on both lists was already off.
      const both = edited((d) => {
        d.sourceSwitches = { on: ['KIB', 'MyChanges'], off: ['MyChanges'] };
      });
      expect(lines(off, both)).toEqual(["Collections: Kibbles' Compendium on"]);
      // A list that only respells what the reader reads alike is no change.
      const spelled = edited((d) => {
        d.sourceSwitches = { off: ['MyChanges', 7 as unknown as string] };
      });
      expect(lines(off, spelled).filter((l) => l.startsWith('Collections'))).toEqual([]);
      const many = edited((d) => {
        d.sourceSwitches = { off: ['A1', 'A2', 'A3', 'A4', 'A5'] };
      });
      expect(lines(base(), many)).toEqual(['Collections: A1 off, A2 off, A3 off +2 more']);
    } finally {
      setHomebrewSourceNames(new Map());
    }
  });

  it('names a field it does not describe rather than reporting no difference', () => {
    const from = edited((d) => {
      d.classes = [wizard(1), { ...wizard(1), ref: { name: 'Fighter', source: 'PHB' } }];
    });
    const to = edited((d) => {
      d.classes = [...from.classes].reverse();
    });
    expect(lines(from, to)).toEqual(['Class details']);
  });
});

describe('burstKey', () => {
  const change = (kind: DocChange['kind'], structural = false): DocChange => ({
    kind,
    line: kind,
    structural,
  });

  it('cannot merge an empty or structural step', () => {
    expect(burstKey([])).toBeUndefined();
    expect(burstKey([change('hp'), change('class', true)])).toBeUndefined();
    expect(burstKey([change('other', true)])).toBeUndefined();
  });

  it('keys taking hits the same with or without temp HP', () => {
    expect(burstKey([change('hp')])).toBe(burstKey([change('tempHp'), change('hp')]));
    expect(burstKey([change('hp')])).toBe(burstKey([change('hp'), change('deathSaves')]));
  });

  it('keys different kinds of edit apart', () => {
    expect(burstKey([change('hp')])).not.toBe(burstKey([change('notes')]));
    expect(burstKey([change('hp'), change('slots')])).toBe('spend+vitals');
  });
});

describe('summarizeChanges', () => {
  it('caps the list with a count of the rest', () => {
    const many = Array.from({ length: 5 }, (_, i) => ({
      kind: 'notes' as const,
      line: `line ${i}`,
      structural: false,
    }));
    expect(summarizeChanges(many, 3)).toEqual(['line 0', 'line 1', 'line 2', '…and 2 more']);
    expect(summarizeChanges(many)).toHaveLength(5);
  });
});

describe('effects in play', () => {
  const bless = { id: 'b1', name: 'Bless', parts: [{ kind: 'acBonus' as const, amount: 1 }] };
  const haste = { id: 'h1', name: 'Haste', parts: [] };

  it('keeps the key of a document saved before effects existed', () => {
    // Captured from main before effects were added: the save journal compares
    // hashes the previous app wrote, so this string must never drift.
    const doc = newCharacterDoc('fixed', 'Fixed', 'tag');
    doc.createdAt = '2026-01-01T00:00:00.000Z';
    doc.updatedAt = '2026-01-01T00:00:00.000Z';
    const before =
      '{"abilities":{"base":{"cha":10,"con":10,"dex":10,"int":10,"str":10,"wis":10},"method":"standard"},"allowedSources":[],"choices":{},"classes":[],"customEffects":[],"dataTag":"tag","equipment":[],"feats":[],"hpMethod":"average","name":"Fixed","notes":"","overrides":{},"play":{"conditions":[],"currency":{"cp":0,"ep":0,"gp":0,"pp":0,"sp":0},"currentHp":0,"deathSaves":{"fail":0,"success":0},"hitDiceSpent":{},"hpInitialized":false,"inspiration":false,"pactSlotsSpent":0,"resources":[],"slotsSpent":[],"tempHp":0,"turn":{"action":false,"bonus":false,"reaction":false},"xp":0},"rulesVersion":"2014","spellcasting":{}}';
    expect(contentKey(doc)).toBe(before);
    doc.play.activeEffects = [];
    expect(contentKey(doc)).toBe(before);
    doc.keptEffects = [];
    expect(contentKey(doc)).toBe(before);
  });

  it('reads none in play the same as none listed', () => {
    const empty = edited((d) => {
      d.play.activeEffects = [];
    });
    expect(diffDocs(base(), empty)).toEqual([]);
    expect(sameContent(base(), empty)).toBe(true);
  });

  it('sees an effect switched off as a change', () => {
    const on = edited((d) => {
      d.play.activeEffects = [bless];
    });
    const off = edited((d) => {
      d.play.activeEffects = [{ ...bless, off: true }];
    });
    expect(sameContent(on, off)).toBe(false);
    expect(lines(on, off)).toEqual(['Bless off']);
    expect(lines(off, on)).toEqual(['Bless on']);
  });

  it('reports effects that only change order, since the first added counts', () => {
    const ab = edited((d) => {
      d.play.activeEffects = [bless, haste];
    });
    const ba = edited((d) => {
      d.play.activeEffects = [haste, bless];
    });
    expect(sameContent(ab, ba)).toBe(false);
    expect(lines(ab, ba)).not.toEqual([]);
  });

  it('names effects added, ended and edited', () => {
    const blessed = edited((d) => {
      d.play.activeEffects = [bless];
    });
    const hasted = edited((d) => {
      d.play.activeEffects = [haste];
    });
    expect(lines(base(), blessed)).toEqual(['Effects: +Bless']);
    expect(lines(blessed, hasted)).toEqual(['Effects: +Haste, −Bless']);
    const stronger = edited((d) => {
      d.play.activeEffects = [{ ...bless, parts: [{ kind: 'acBonus', amount: 2 }] }];
    });
    expect(lines(blessed, stronger)).toEqual(['Bless edited']);
  });

  it('names effects kept, kept again under their name, and forgotten', () => {
    const ember = { id: 'k1', name: 'Ember blessing', parts: [] };
    const kept = edited((d) => {
      d.keptEffects = [ember];
    });
    const again = edited((d) => {
      d.keptEffects = [{ ...ember, id: 'k2', parts: [{ kind: 'acBonus', amount: 1 }] }];
    });
    const frost = edited((d) => {
      d.keptEffects = [{ id: 'k3', name: 'Frost ward', parts: [] }];
    });
    expect(lines(base(), kept)).toEqual(['Kept: +Ember blessing']);
    expect(lines(kept, again)).toEqual(['Ember blessing kept again']);
    expect(lines(kept, frost)).toEqual(['Kept: +Frost ward, −Ember blessing']);
    expect(sameContent(base(), kept)).toBe(false);
  });
});

describe('added spells', () => {
  const bolt = {
    spell: { name: 'Fire Bolt', source: 'PHB' },
    ability: 'wis',
    uses: 'will',
  } as const;
  const shield = {
    spell: { name: 'Shield', source: 'PHB' },
    ability: 'wis',
    uses: 'long',
  } as const;

  it('names what was added and taken off', () => {
    const one = edited((d) => {
      d.addedSpells = [bolt];
    });
    const swapped = edited((d) => {
      d.addedSpells = [shield];
    });
    expect(lines(base(), one)).toEqual(['Added spells: +Fire Bolt']);
    expect(lines(one, swapped)).toEqual(['Added spells: +Shield, −Fire Bolt']);
    expect(
      lines(
        one,
        edited((d) => (d.addedSpells = [{ ...bolt, ability: 'cha' }])),
      ),
    ).toEqual(['Added spell details']);
  });

  it('reads none added as absent, so an older document keeps its key', () => {
    const empty = edited((d) => {
      d.addedSpells = [];
    });
    expect(contentKey(empty)).toBe(contentKey(base()));
    expect(diffDocs(base(), empty)).toEqual([]);
  });
});

describe('campaign, pinned, bio, campaignLog, and containers', () => {
  const bagId = '11111111-2222-3333-4444-555555555555';
  const pouchId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

  it('normalizes empty or falsy new optional fields in contentKey so legacy hashes stay identical', () => {
    const legacy = newCharacterDoc('fixed', 'Fixed', 'tag');
    legacy.createdAt = '2026-01-01T00:00:00.000Z';
    legacy.updatedAt = '2026-01-01T00:00:00.000Z';
    const expected =
      '{"abilities":{"base":{"cha":10,"con":10,"dex":10,"int":10,"str":10,"wis":10},"method":"standard"},"allowedSources":[],"choices":{},"classes":[],"customEffects":[],"dataTag":"tag","equipment":[],"feats":[],"hpMethod":"average","name":"Fixed","notes":"","overrides":{},"play":{"conditions":[],"currency":{"cp":0,"ep":0,"gp":0,"pp":0,"sp":0},"currentHp":0,"deathSaves":{"fail":0,"success":0},"hitDiceSpent":{},"hpInitialized":false,"inspiration":false,"pactSlotsSpent":0,"resources":[],"slotsSpent":[],"tempHp":0,"turn":{"action":false,"bonus":false,"reaction":false},"xp":0},"rulesVersion":"2014","spellcasting":{}}';
    expect(contentKey(legacy)).toBe(expected);

    const normalized: CharacterDoc = {
      ...structuredClone(legacy),
      pinned: false,
      campaign: '   ',
      containers: [],
      campaignLog: [],
      bio: { appearance: '', ideals: '  ' },
    };
    expect(contentKey(normalized)).toBe(expected);
    expect(sameContent(legacy, normalized)).toBe(true);
    expect(diffDocs(legacy, normalized)).toEqual([]);

    const withBlankField = edited((d) => {
      d.bio = { appearance: 'Tall', flaws: '' };
    });
    const withoutBlankField = edited((d) => {
      d.bio = { appearance: 'Tall' };
    });
    expect(sameContent(withBlankField, withoutBlankField)).toBe(true);
    expect(diffDocs(withBlankField, withoutBlankField)).toEqual([]);
  });

  it('diffs campaign and pinned without falling through to other, and coalesces campaign typing', () => {
    const strahd = edited((d) => {
      d.campaign = 'Curse of Strahd';
    });
    const frost = edited((d) => {
      d.campaign = 'Icewind Dale';
    });
    const campDiff = diffDocs(base(), strahd);
    expect(campDiff).toEqual([
      { kind: 'campaign', line: 'Campaign: none → "Curse of Strahd"', structural: false },
    ]);
    expect(burstKey(campDiff)).toBe('text');
    expect(lines(strahd, frost)).toEqual(['Campaign: "Curse of Strahd" → "Icewind Dale"']);
    expect(lines(strahd, base())).toEqual(['Campaign: "Curse of Strahd" → none']);

    const pinned = edited((d) => {
      d.pinned = true;
    });
    const pinDiff = diffDocs(base(), pinned);
    expect(pinDiff).toEqual([{ kind: 'pinned', line: 'Pinned no → yes', structural: false }]);
    expect(lines(pinned, base())).toEqual(['Pinned yes → no']);
    expect(burstKey(pinDiff)).toBe('pinned');
  });

  it('diffs each bio field as non-structural text so rapid typing coalesces', () => {
    const filled = edited((d) => {
      d.bio = {
        appearance: 'Silver hair',
        personality: 'Soft-spoken',
        ideals: 'Freedom',
        bonds: 'My sister',
        flaws: 'Too curious',
        backstory: 'Raised on the coast',
      };
    });
    const changes = diffDocs(base(), filled);
    expect(changes).toEqual([
      { kind: 'bio', line: 'Appearance edited', structural: false },
      { kind: 'bio', line: 'Personality traits edited', structural: false },
      { kind: 'bio', line: 'Ideals edited', structural: false },
      { kind: 'bio', line: 'Bonds edited', structural: false },
      { kind: 'bio', line: 'Flaws edited', structural: false },
      { kind: 'bio', line: 'Backstory edited', structural: false },
    ]);
    expect(burstKey(changes)).toBe('text');

    const clearedBackstory = edited((d) => {
      d.bio = { ...filled.bio, backstory: '' };
    });
    expect(lines(filled, clearedBackstory)).toEqual(['Backstory cleared']);
    expect(burstKey(diffDocs(filled, clearedBackstory))).toBe('text');
  });

  it('diffs campaignLog additions, edits, removals, and reordering', () => {
    const s1 = {
      id: 'l1',
      kind: 'session' as const,
      title: 'Session 1',
      body: 'Entered Barovia',
      createdAt: '2026-01-01',
    };
    const npc = {
      id: 'l2',
      kind: 'npc' as const,
      title: 'Ismark',
      createdAt: '2026-01-02',
    };
    const one = edited((d) => {
      d.campaignLog = [s1];
    });
    const updated = edited((d) => {
      d.campaignLog = [{ ...s1, body: 'Entered Barovia and met Ismark' }];
    });
    const two = edited((d) => {
      d.campaignLog = [s1, npc];
    });
    const swapped = edited((d) => {
      d.campaignLog = [npc, s1];
    });
    expect(lines(base(), one)).toEqual(['Added log entry "Session 1"']);
    expect(lines(one, updated)).toEqual(['Updated log entry "Session 1"']);
    expect(lines(one, base())).toEqual(['Removed log entry "Session 1"']);
    expect(lines(two, swapped)).toEqual(['Campaign log order']);
  });

  it('diffs containers (add, remove, rename, weightless, reorder) in the gear burst family', () => {
    const bag = { id: bagId, name: 'Bag of Holding', weightless: true };
    const pouch = { id: pouchId, name: 'Belt Pouch', weightless: false };
    const withBag = edited((d) => {
      d.containers = [bag];
    });
    const renamedAndCarried = edited((d) => {
      d.containers = [{ ...bag, name: 'Handy Haversack', weightless: false }];
    });
    const both = edited((d) => {
      d.containers = [bag, pouch];
    });
    const reordered = edited((d) => {
      d.containers = [pouch, bag];
    });

    const addDiff = diffDocs(base(), withBag);
    expect(addDiff).toEqual([
      { kind: 'containers', line: 'Added container "Bag of Holding"', structural: false },
    ]);
    expect(burstKey(addDiff)).toBe('gear');
    expect(lines(withBag, base())).toEqual(['Removed container "Bag of Holding"']);
    expect(lines(withBag, renamedAndCarried)).toEqual([
      'Container renamed: "Bag of Holding" → "Handy Haversack"',
      'Container "Handy Haversack": weightless → carried',
    ]);
    expect(lines(renamedAndCarried, withBag)).toEqual([
      'Container renamed: "Handy Haversack" → "Bag of Holding"',
      'Container "Bag of Holding": carried → weightless',
    ]);
    expect(lines(both, reordered)).toEqual(['Container order']);
  });

  it('resolves equipment locations to container names, Backpack, Stored, or orphaned id', () => {
    const rope = {
      id: 'e1',
      ref: { name: 'Hempen Rope', source: 'PHB' },
      qty: 1,
      equipped: false,
      attuned: false,
    };
    const inBackpack = edited((d) => {
      d.equipment = [rope];
    });
    const inStored = edited((d) => {
      d.equipment = [{ ...rope, location: 'stored' }];
    });
    const inBag = edited((d) => {
      d.containers = [{ id: bagId, name: 'Bag of Holding', weightless: true }];
      d.equipment = [{ ...rope, location: bagId }];
    });
    const inOrphan = edited((d) => {
      d.equipment = [{ ...rope, location: 'orphan-id' }];
    });

    expect(lines(inBackpack, inStored)).toEqual(['Hempen Rope location: Backpack → Stored']);
    expect(lines(inBackpack, inBag)).toContain('Hempen Rope location: Backpack → Bag of Holding');
    expect(lines(inBag, inBackpack)).toContain('Hempen Rope location: Bag of Holding → Backpack');
    expect(lines(inBag, inBackpack).join('\n')).not.toContain(bagId);
    expect(lines(inBackpack, inOrphan)).toEqual(['Hempen Rope location: Backpack → orphan-id']);
  });

  it('surfaces all five new fields alongside HP and equipment in restore previews', () => {
    const current = edited((d) => {
      d.campaign = 'Curse of Strahd';
      d.pinned = true;
      d.containers = [{ id: bagId, name: 'Bag of Holding', weightless: true }];
      d.equipment = [
        {
          id: 'e1',
          ref: { name: 'Rope', source: 'PHB' },
          qty: 1,
          equipped: false,
          attuned: false,
          location: bagId,
        },
      ];
      d.bio = { backstory: 'Born in Barovia' };
      d.campaignLog = [{ id: 'l1', kind: 'session', title: 'Session 1', createdAt: '2026-01-01' }];
      d.play.currentHp = 20;
    });
    const snapshot = edited((d) => {
      d.equipment = [
        {
          id: 'e1',
          ref: { name: 'Rope', source: 'PHB' },
          qty: 1,
          equipped: false,
          attuned: false,
        },
      ];
      d.play.currentHp = 12;
    });

    expect(lines(current, snapshot)).toEqual([
      'Campaign: "Curse of Strahd" → none',
      'Pinned yes → no',
      'Rope location: Bag of Holding → Backpack',
      'Removed container "Bag of Holding"',
      'Backstory cleared',
      'Removed log entry "Session 1"',
      'HP 20 → 12',
    ]);
  });
});
