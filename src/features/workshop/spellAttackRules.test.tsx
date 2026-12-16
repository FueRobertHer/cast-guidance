// @vitest-environment jsdom
// The Attack roll card's rules (`castGuidance.spellAttack`): several attacks,
// a critical hit's range and dice, and a 1 that makes them all miss, written
// only where they differ from the spell's text, saved and read back.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EntityRegistry } from '@/data5e/normalize';

vi.mock('@/data5e/hooks', () => ({
  useTypePacks: () => ({ status: 'ready', error: null, offline: false, retry: () => undefined }),
}));

import { spellAttackModifiers, spellAttackPlan } from '@/play/spellAttacks';
import { spellRollActions } from '@/play/spellRolls';
import { readStored, writeEntry } from './copyWriter';
import { editor as spell } from './editors/SpellEditor';
import type { Json } from './editorTypes';
import {
  attackRulesAtLevel,
  attackRulesOf,
  attackRulesSummary,
  withAttackRules,
} from './spellAttackRules';

afterEach(cleanup);

/** The editor on screen, as the Workshop holds it; returns the draft as it stands. */
function mount(start: Json, options: { original?: Json; readOnly?: boolean } = {}) {
  let latest = start;
  function Harness() {
    const [draft, setDraft] = useState(start);
    latest = draft;
    const change = (patch: Json) =>
      setDraft((d) => {
        const next = { ...d, ...patch };
        for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k];
        return next;
      });
    return (
      <spell.Body
        draft={draft}
        change={change}
        registry={new EntityRegistry()}
        original={options.original}
        readOnly={options.readOnly ?? false}
      />
    );
  }
  render(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  );
  return () => latest;
}

const section = (name: string) =>
  screen.getByRole('heading', { name }).parentElement as HTMLElement;
const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));
const addRule = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const save = (draft: Json, original?: Json) =>
  writeEntry({ original, draft, source: 'MyHomebrew', mode: original ? 'changes' : 'full' });
const readBack = (saved: Json, original: Json) => {
  const { entry, lost } = readStored(saved, original);
  expect(lost).toBe(0);
  return entry;
};
const rulesOf = (draft: Json) => (draft.castGuidance as Json | undefined)?.spellAttack;
/** The Damage cards' lines, in order. */
const damageCards = () =>
  within(section('What it does'))
    .queryAllByText(/^\d*d\d+(?: \w+)? damage$/)
    .map((n) => n.textContent);

const blankAttack = (name: string, entries: string[], level = 1): Json => ({
  ...spell.blank(),
  name,
  level,
  spellAttack: ['R'],
  entries,
});

// The pinned release's own text (v2.42.0), as in src/play/spellAttacks.test.ts.
const JIMS: Json = {
  name: "Jim's Magic Missile",
  source: 'AI',
  level: 1,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 120 } },
  components: { v: true, s: true, m: 'a magic missile', r: true },
  duration: [{ type: 'instant' }],
  spellAttack: ['R'],
  entries: [
    'You create three twisting, whistling, hypoallergenic, gluten-free darts of magical force. Each dart targets a creature of your choice that you can see within range. Make a ranged spell attack for each missile. On a hit, a missile deals {@damage 2d4} force damage to its target.',
    'If the attack roll scores a critical hit, the target of that missile takes {@damage 5d4} force damage instead of you rolling damage twice for a critical hit. If the attack roll for any missile is a 1, all missiles miss their targets and blow up in your face, dealing 1 force damage per missile to you.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'At Higher Levels',
      entries: [
        'When you cast this spell using a spell slot of 2nd level or higher, the spell creates one more dart, and the royalty component increases by 1 gp, for each slot level above 1st.',
      ],
    },
  ],
};

const BLADE: Json = {
  name: 'Blade of Disaster',
  source: 'TCE',
  level: 9,
  school: 'C',
  time: [{ number: 1, unit: 'bonus' }],
  range: { type: 'point', distance: { type: 'feet', amount: 60 } },
  components: { v: true, s: true },
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  spellAttack: ['M'],
  entries: [
    'You create a blade-shaped planar rift about 3 feet long in an unoccupied space you can see within range. The blade lasts for the duration. When you cast this spell, you can make up to two melee spell attacks with the blade, each one against a creature, loose object, or structure within 5 feet of the blade. On a hit, the target takes {@damage 4d12} force damage. This attack scores a critical hit if the number on the {@dice d20} is 18 or higher. On a critical hit, the blade deals an extra {@damage 8d12} force damage (for a total of {@damage 12d12} force damage).',
  ],
};

const SCORCHING: Json = {
  name: 'Scorching Ray',
  source: 'PHB',
  level: 2,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 120 } },
  components: { v: true, s: true },
  duration: [{ type: 'instant' }],
  spellAttack: ['R'],
  entries: [
    'You create three rays of fire and hurl them at targets within range. You can hurl them at one target or several.',
    'Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} fire damage.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'At Higher Levels',
      entries: [
        'When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray for each slot level above 2nd.',
      ],
    },
  ],
};

const openRules = () => fireEvent.click(screen.getByText('Attacks and critical hits'));

describe('a new spell of one attack roll', () => {
  it('shows its reach and the rules folded away, and writes nothing until one is set', () => {
    const draft = mount(
      blankAttack('Spark', ['Make a ranged spell attack. {@damage 1d10} fire damage.']),
    );
    expect(screen.getByText('One attack')).toBeTruthy();
    expect(screen.getByText('Uses your spell attack bonus')).toBeTruthy();
    openRules();
    // Several-attack, crit, and misfire fields stay tucked behind their add pills.
    expect(screen.queryByLabelText('Label per attack')).toBeNull();
    expect(screen.queryByLabelText('Critical hit on a d20 of')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Misfire on a 1' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Critical hit rules' })).toBeTruthy();
    expect(draft().castGuidance).toBeUndefined();
  });

  it('widens its critical hit range to 18 to 20, and removing crit rules clears guidance', () => {
    const draft = mount(
      blankAttack('Keen Lance', ['Make a melee spell attack. {@damage 3d8} piercing damage.']),
    );
    openRules();
    addRule('Critical hit rules');
    fireEvent.change(screen.getByLabelText('Critical hit on a d20 of'), {
      target: { value: '18' },
    });
    expect(rulesOf(draft())).toEqual({ critFrom: 18 });
    expect(spellAttackModifiers(save(draft()))).toEqual({ critFrom: 18 });
    // One attack: no plan, so nothing else changes how the rolls are made.
    expect(spellAttackPlan(save(draft()), { characterLevel: 5 })).toBeUndefined();
    expect(screen.getByText(/critical hit on 18 to 20/)).toBeTruthy();
    expect(screen.getByText('Each cast: crit on 18 to 20.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove critical hit rules' }));
    expect(draft().castGuidance).toBeUndefined();
    expect(screen.queryByLabelText('Critical hit on a d20 of')).toBeNull();
  });
});

describe("a Jim's Magic Missile of your own", () => {
  it('saves three darts, one more a slot, 5d4 on a critical hit and 1 force a dart on a 1', () => {
    const draft = mount(
      blankAttack('Jab Missile', [
        'You hurl darts of force. On a hit, a dart deals {@damage 2d4} force damage.',
      ]),
    );
    openRules();
    type('Attacks per cast', '3');
    type('Extra attacks per higher slot', '1');
    type('Label per attack', 'dart');
    addRule('Critical hit rules');
    type('Critical hit damage', '5d4');
    addRule('Misfire on a 1');
    type('Self-damage per attack', '1');
    fireEvent.change(screen.getByLabelText('Damage type'), { target: { value: 'force' } });

    expect(rulesOf(draft())).toEqual({
      count: 3,
      morePerSlot: 1,
      unit: 'dart',
      critDice: '5d4',
      allMissOnOne: { selfDamagePerAttack: 1, damageType: 'force' },
    });
    const saved = save(draft());
    const plan = spellAttackPlan(saved, { characterLevel: 5, slotLevel: 1 });
    expect(plan).toMatchObject({
      count: 3,
      unit: 'dart',
      critExpr: '5d4',
      allMissOnOne: { selfDamagePerAttack: 1, damageType: 'force' },
    });
    expect(spellAttackPlan(saved, { characterLevel: 5, slotLevel: 3 })?.count).toBe(5);
    expect(spellRollActions(saved, { characterLevel: 5 })).toEqual([
      expect.objectContaining({ expr: '2d4', variant: 'damage', critExpr: '5d4' }),
    ]);

    // The card says it all in a line, and the preview rolls it.
    expect(
      screen.getByText(
        'Uses your spell attack bonus · 3 darts, 1 more per slot level above 1st · a critical hit rolls 5d4 instead of doubling · a 1 on any dart makes every dart miss, 1 force damage per dart to you',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Each cast: 3 darts, 2d4 each · crit 5d4 · all miss on a 1.'),
    ).toBeTruthy();
    expect(screen.getByText(/With a 2nd-level slot: 4 darts\./)).toBeTruthy();
  });

  it('clears its critical hit dice back to doubling, and refuses dice the sheet cannot roll', () => {
    const draft = mount(blankAttack('Sting', ['{@damage 1d6} piercing damage.']));
    openRules();
    addRule('Critical hit rules');
    type('Critical hit damage', '3d6');
    expect(rulesOf(draft())).toEqual({ critDice: '3d6' });
    type('Critical hit damage', '3d6 x');
    // Kept as typed and marked, with the last good dice still stored.
    expect(box('Critical hit damage').value).toBe('3d6 x');
    expect(box('Critical hit damage').getAttribute('aria-invalid')).toBe('true');
    expect(rulesOf(draft())).toEqual({ critDice: '3d6' });
    type('Critical hit damage', '');
    expect(draft().castGuidance).toBeUndefined();
    expect(box('Critical hit damage').getAttribute('aria-invalid')).toBe('false');
    expect(spellAttackModifiers(save(draft()))).toBeUndefined();
  });
});

describe('a cantrip whose attacks grow by character level', () => {
  it('writes a count for each tier, and the sheet rolls more at 5, 11 and 17', () => {
    const draft = mount(
      blankAttack('Twin Bolt', ['Make a ranged spell attack. {@damage 1d8} lightning damage.'], 0),
    );
    openRules();
    tick('More attacks at levels 5, 11, and 17');
    expect(rulesOf(draft())).toEqual({ count: { byLevel: { 1: 1, 5: 2, 11: 3, 17: 4 } } });
    type('At level 17', '5');
    type('Label per attack', 'bolt');
    const saved = save(draft());
    const at = (characterLevel: number) =>
      spellAttackPlan(saved, { characterLevel, slotLevel: 0 })?.count ?? 1;
    expect([at(1), at(5), at(11), at(17)]).toEqual([1, 2, 3, 5]);
    expect(screen.getByText(/At levels 1, 5, 11 and 17: 1, 2, 3 and 5 bolts\./)).toBeTruthy();
    expect(screen.getByText('Each cast: 2 bolts, 1d8 each.')).toBeTruthy();

    // Made a 1st-level spell, the table becomes its 1st-level count.
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: '1' } });
    expect(rulesOf(draft())).toEqual({ unit: 'bolt' });
  });
});

describe('a copy of a book spell', () => {
  it("shows Jim's Magic Missile's rules from its text, and writes none until one changes", () => {
    const draft = mount(structuredClone(JIMS), { original: JIMS });
    expect(screen.getByText('Set')).toBeTruthy();
    // The text's dice for a critical hit are no Damage card: one card, of 2d4.
    expect(damageCards()).toEqual(['2d4 force damage']);
    expect(
      screen.getByText('Each cast: 3 darts, 2d4 each · crit 5d4 · all miss on a 1.'),
    ).toBeTruthy();
    expect(box('Attacks per cast').placeholder).toBe('3');
    expect(box('Attacks per cast').value).toBe('');
    expect(box('Critical hit damage').placeholder).toBe('5d4');
    expect(screen.getByText('Any natural 1 makes all attacks miss')).toBeTruthy();
    expect(box('Self-damage per attack').value).toBe('1');
    expect(draft().castGuidance).toBeUndefined();
  });

  it('writes false to turn off what the text says, and it holds when saved and read back', () => {
    const draft = mount(structuredClone(JIMS), { original: JIMS });
    fireEvent.click(screen.getByRole('button', { name: 'Remove misfire on a 1' }));
    tick('Different target for each');
    expect(rulesOf(draft())).toEqual({ allMissOnOne: false, distinctTargets: true });
    const saved = save(draft(), JIMS);
    const back = readBack(saved, JIMS);
    const plan = spellAttackPlan(back, { characterLevel: 5, slotLevel: 1 });
    expect(plan?.allMissOnOne).toBeUndefined();
    expect(plan?.distinctTargets).toBe(true);
    // Added back, the text's rule holds again and nothing of its own is left.
    cleanup();
    const again = mount(back, { original: JIMS });
    addRule('Misfire on a 1');
    tick('Different target for each');
    expect(rulesOf(again())).toBeUndefined();
  });

  it("keeps Scorching Ray's ray a slot when its count changes, without crit or misfire clutter", () => {
    const draft = mount(structuredClone(SCORCHING), { original: SCORCHING });
    expect(screen.queryByLabelText('Critical hit on a d20 of')).toBeNull();
    expect(screen.queryByText('Any natural 1 makes all attacks miss')).toBeNull();
    expect(screen.getByRole('button', { name: 'Critical hit rules' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Misfire on a 1' })).toBeTruthy();
    expect(box('Extra attacks per higher slot').placeholder).toBe('1');
    type('Attacks per cast', '4');
    expect(rulesOf(draft())).toEqual({ count: 4, morePerSlot: 1 });
    const back = readBack(save(draft(), SCORCHING), SCORCHING);
    expect(spellAttackPlan(back, { characterLevel: 5, slotLevel: 3 })?.count).toBe(5);
    // Back to the text's count, the text's scaling holds alone.
    type('Attacks per cast', '');
    expect(draft().castGuidance).toBeUndefined();
  });

  it('shows Blade of Disaster read only, its rules in the card, and no stray Damage cards', () => {
    mount(structuredClone(BLADE), { original: BLADE, readOnly: true });
    expect(damageCards()).toEqual(['4d12 force damage']);
    expect(
      screen.getByText(
        'Uses your spell attack bonus · up to 2 attacks · critical hit on 18 to 20 · a critical hit rolls 12d12 instead of doubling',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Attacks and critical hits')).toBeNull();
    expect(
      screen.getByText('Each cast: up to 2 attacks, 4d12 each · crit on 18 to 20 · crit 12d12.'),
    ).toBeTruthy();
  });

  it('takes the rules away with the Attack roll card, and the dice it hid come back', () => {
    const draft = mount(structuredClone(BLADE), { original: BLADE });
    fireEvent.change(screen.getByLabelText('Critical hit on a d20 of'), {
      target: { value: '20' },
    });
    expect(rulesOf(draft())).toEqual({ critFrom: 20 });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Melee spell attack' }));
    expect(draft().spellAttack).toBeUndefined();
    expect(draft().castGuidance).toBeUndefined();
    expect(damageCards()).toEqual(['4d12 force damage', '8d12 force damage', '12d12 force damage']);
  });
});

describe('typing in the boxes', () => {
  it('keeps a number on the way to another, where the text says the same', () => {
    const draft = mount(blankAttack('Volley', ['{@damage 1d6} piercing damage.']));
    openRules();
    type('Attacks per cast', '1');
    expect(box('Attacks per cast').value).toBe('1');
    expect(draft().castGuidance).toBeUndefined();
    type('Attacks per cast', '12');
    expect(rulesOf(draft())).toEqual({ count: 12 });
    type('Attacks per cast', '');
    expect(box('Attacks per cast').value).toBe('');
    expect(draft().castGuidance).toBeUndefined();
  });

  it("keeps the text's word and dice while typing past them on a copy", () => {
    const draft = mount(structuredClone(JIMS), { original: JIMS });
    const unit = attackRulesOf(JIMS).unit;
    type('Label per attack', unit);
    expect(box('Label per attack').value).toBe(unit);
    type('Label per attack', `${unit}s`);
    expect(rulesOf(draft())).toEqual({ unit: `${unit}s` });
    type('Critical hit damage', '5d4');
    expect(box('Critical hit damage').value).toBe('5d4');
    type('Critical hit damage', '5d4+1');
    expect(rulesOf(draft())).toEqual({ unit: `${unit}s`, critDice: '5d4+1' });
  });
});

describe("a copy's other flags", () => {
  it("writes false for Blade of Disaster's up to", () => {
    const draft = mount(structuredClone(BLADE), { original: BLADE });
    tick('Up to this many targets');
    expect(rulesOf(draft())).toEqual({ upTo: false });
    const back = readBack(save(draft(), BLADE), BLADE);
    expect(spellAttackPlan(back, { characterLevel: 17, slotLevel: 9 })?.upTo).toBeUndefined();
  });

  it('reads the misfire of a text whose count it cannot read, and turns it off', () => {
    const odd: Json = {
      ...blankAttack('Odd Shards', [
        'Shards fly. On a hit, a shard deals {@damage 1d4} force damage. If the attack roll for any shard is a 1, all shards miss and explode, dealing 2 force damage per shard to you.',
      ]),
      castGuidance: { v: 1, spellAttack: { count: 3 } },
    };
    const draft = mount(odd);
    expect(screen.getByText(/a 1 on any attack makes every attack miss/)).toBeTruthy();
    expect(screen.getByText(/all miss on a 1/)).toBeTruthy();
    expect(screen.getByText('Any natural 1 makes all attacks miss')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove misfire on a 1' }));
    expect(rulesOf(draft())).toEqual({ count: 3, allMissOnOne: false });
  });
});

describe('withAttackRules', () => {
  it('writes nothing for the rules the text already gives', () => {
    expect(withAttackRules(JIMS, attackRulesOf(JIMS))).toEqual({ castGuidance: undefined });
  });

  it('keeps other guidance when the rules go', () => {
    const draft = { ...JIMS, castGuidance: { v: 1, effects: [], spellAttack: { critFrom: 19 } } };
    expect(withAttackRules(draft, attackRulesOf(JIMS))).toEqual({
      castGuidance: { v: 1, effects: [] },
    });
  });

  it('says nothing of a spell of one plain attack', () => {
    const draft = blankAttack('Plain', ['{@damage 1d10} fire damage.']);
    expect(attackRulesSummary(attackRulesOf(draft), 1)).toBeUndefined();
  });

  it('matches the sheet on every rule the copy of Jim’s Magic Missile reads', () => {
    expect(attackRulesOf(JIMS)).toMatchObject({
      count: 3,
      perSlot: 1,
      critFrom: 20,
      critDice: '5d4',
      misfire: { selfDamagePerAttack: 1, damageType: 'force' },
    });
  });

  it('stores count: 1 alongside morePerSlot on a 1-attack spell so higher slots actually scale', () => {
    const draft = mount(blankAttack('Spellfire Bolt', ['{@damage 2d10} radiant damage.']));
    openRules();
    type('Extra attacks per higher slot', '1');
    expect(rulesOf(draft())).toEqual({ count: 1, morePerSlot: 1 });
    expect(box('Extra attacks per higher slot').value).toBe('1');
    expect(spellAttackPlan(draft(), { characterLevel: 5, slotLevel: 1 })).toBeUndefined();
    expect(spellAttackPlan(draft(), { characterLevel: 5, slotLevel: 3 })?.count).toBe(3);

    // Raising count to 3 and returning it to 1 keeps the per-slot scaling.
    type('Attacks per cast', '3');
    expect(rulesOf(draft())).toEqual({ count: 3, morePerSlot: 1 });
    type('Attacks per cast', '1');
    expect(rulesOf(draft())).toEqual({ count: 1, morePerSlot: 1 });

    // Clearing per-slot returns castGuidance to clean undefined.
    type('Extra attacks per higher slot', '0');
    expect(draft().castGuidance).toBeUndefined();
  });

  it('clears morePerSlot (and its paired count: 1) when moving to cantrip or 9th level', () => {
    const onePlus: Json = {
      ...blankAttack('Flare', ['{@damage 2d10} radiant damage.']),
      castGuidance: { v: 1, spellAttack: { count: 1, morePerSlot: 1 } },
    };
    expect(attackRulesAtLevel(onePlus, 0)).toEqual({ castGuidance: undefined });
    expect(attackRulesAtLevel(onePlus, 9)).toEqual({ castGuidance: undefined });

    const threePlus: Json = {
      ...blankAttack('Rays', ['{@damage 2d6} fire damage.']),
      castGuidance: { v: 1, spellAttack: { count: 3, morePerSlot: 1 } },
    };
    expect(attackRulesAtLevel(threePlus, 0)).toEqual({
      castGuidance: { v: 1, spellAttack: { count: 3 } },
    });
    expect(attackRulesAtLevel(threePlus, 9)).toEqual({
      castGuidance: { v: 1, spellAttack: { count: 3 } },
    });
  });

  it('writes allMissOnOne: {} when adding misfire without self-damage, and shows out-of-set critFrom as written', () => {
    const start: Json = {
      ...blankAttack('Keen Volley', ['{@damage 1d6} force damage.']),
      castGuidance: { v: 1, spellAttack: { count: 2, critFrom: 17 } },
    };
    const draft = mount(start);
    expect(screen.getByRole('option', { name: '17 to 20, as written' })).toBeTruthy();
    addRule('Misfire on a 1');
    expect(rulesOf(draft())).toEqual({ count: 2, critFrom: 17, allMissOnOne: {} });
  });

  it('keeps cantrip tier boxes mounted while editing equal numbers and flags out-of-range numbers', () => {
    const cantrip: Json = {
      ...blankAttack('Beams', ['{@damage 1d10} force damage.']),
      level: 0,
    };
    mount(cantrip);
    openRules();
    tick('More attacks at levels 5, 11, and 17');
    type('At level 5', '1');
    type('At level 11', '1');
    type('At level 17', '1');
    // The four tier boxes stay visible instead of yanking focus mid-edit.
    expect(box('At level 17').value).toBe('1');
    type('At level 17', '25');
    expect(box('At level 17').getAttribute('aria-invalid')).toBe('true');
    fireEvent.blur(box('At level 17'));
    expect(box('At level 17').value).toBe('20');
  });
});
