// @vitest-environment jsdom
// Play tab round 2, PR 21 (DS SpellRow): a class row nothing can pay for reads
// muted on the control that casts (Cast, the "Cast ·" dice chip, or the attack
// chip), and still casts, spending nothing (TEST-003). The test is the
// prompt's own: no tile left that can pay. So a row with a pact slot, a Mystic
// Arcanum, a ritual, Sorcery Points, a grant's use or an item's charges left
// never reads muted, and neither does a cantrip, a running concentration
// spell, or an at-will grant, which casts at once.
import 'fake-indexeddb/auto';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterDoc, DataEntity } from '@/engine/types';
import {
  castHeld,
  castNote,
  castTiles,
  classEntry,
  HARNESS_TIMEOUT,
  left,
  playSpellRows,
  renderSheet,
  resetSheetHarness,
  sorcerer,
  testCharacter,
} from '../../../../tests-fixtures/sheetHarness';

vi.mock('@/data5e/loader', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

vi.setConfig({ testTimeout: HARNESS_TIMEOUT });

afterEach(resetSheetHarness);

const ref = (name: string) => ({ name, source: 'TST' });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

const NOTHING_LEFT = 'Nothing left to pay: casting marks only your turn';

/**
 * Whether a casting control reads muted: its face's look and its title, which
 * must agree. Found by name first, so a missing control fails rather than
 * passing as "not muted".
 */
function muted(control: HTMLElement): boolean {
  const look = control.querySelector('.cx')?.classList.contains('cx-muted') ?? false;
  expect(control.title === NOTHING_LEFT, `title of ${control.textContent}`).toBe(look);
  return look;
}
const mutedNamed = (name: string) => muted(screen.getByRole('button', { name }));
/** The muted controls on the page, by name. */
const allMuted = () =>
  [...document.querySelectorAll('.cx-muted')].map((m) => m.closest('button')?.textContent);

/** A leveled spell attack, so its attack chip is the one that casts. */
const guidingLight: DataEntity = {
  name: 'Guiding Light',
  source: 'TST',
  level: 1,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: ['A ranged spell attack deals {@damage 4d6} radiant damage on a hit.'],
};
/** A dice-free level 1 spell that concentrates, so it casts from its Cast button. */
const steadyGaze: DataEntity = {
  name: 'Steady Gaze',
  source: 'TST',
  level: 1,
  school: 'E',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  entries: ['You hold your focus.'],
};
/** A cantrip attack: its chip stays bare and never mutes. */
const fireBolt: DataEntity = {
  name: 'Fire Bolt',
  source: 'TST',
  level: 0,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  spellAttack: ['R'],
  entries: ['A ranged spell attack deals {@damage 1d10} fire damage on a hit.'],
};
/** A concentration spell whose dice roll turn after turn. */
const moonShaft: DataEntity = {
  name: 'Moon Shaft',
  source: 'TST',
  level: 2,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  entries: ['A beam deals {@damage 2d10} radiant damage.'],
};
/** A concentration spell that attacks turn after turn: its attack chip, unmuted. */
const moonLance: DataEntity = {
  name: 'Moon Lance',
  source: 'TST',
  level: 2,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  spellAttack: ['R'],
  entries: ['A ranged spell attack deals {@damage 2d8} radiant damage on a hit.'],
};
const spells = { spell: [guidingLight, steadyGaze, fireBolt, moonShaft, moonLance] };

/** A Mage 3 (slots 4 and 2) with a spell of each kind of casting control prepared. */
function wizard(): CharacterDoc {
  const doc = testCharacter('Quill', [classEntry('Mage', 3)], { int: 16 });
  const known = [ref('Searing Bolt'), ref('Guiding Light'), ref('Steady Gaze'), ref('Fire Bolt')];
  doc.spellcasting = { 'mage|tst': { known, prepared: known.slice(0, 3) } };
  return doc;
}

describe('a class row nothing can pay for (PR 21)', () => {
  it('mutes Cast, the Cast · chip and the attack chip once no slot is left at the level or above', async () => {
    const doc = wizard();
    // Every 1st-level slot spent; one 2nd-level slot left to upcast with.
    doc.play.slotsSpent = [4, 1, 0, 0, 0, 0, 0, 0, 0];
    const sheet = await renderSheet(doc, { extra: spells });
    expect(left('Level 2 slot')).toBe(1);
    // The chip shows the dice of the slot the prompt starts on: the 2nd level's.
    expect(mutedNamed('Cast · 3d6')).toBe(false);
    expect(mutedNamed('Cast · Atk +5')).toBe(false);
    expect(mutedNamed('Cast Steady Gaze')).toBe(false);

    press('Level 2 slot 2');
    expect(left('Level 2 slot')).toBe(0);
    expect(mutedNamed('Cast · 2d6')).toBe(true);
    expect(mutedNamed('Cast · Atk +5')).toBe(true);
    expect(mutedNamed('Cast Steady Gaze')).toBe(true);
    // A cantrip spends nothing, so it has nothing to run out of.
    expect(mutedNamed('Atk +5')).toBe(false);
    expect(allMuted()).toEqual(['Cast · Atk +5', 'Cast · 2d6', 'Cast']);

    // Muted, it still casts: the prompt shows its spent tiles and Roll casts
    // with nothing spent, as TEST-003 has it.
    press('Cast · 2d6');
    expect(castTiles()).toEqual([
      '1st level slot, 0 left, cannot pay now',
      '2nd level slot, 0 left, cannot pay now',
    ]);
    expect(castNote()).toBe('Nothing left to spend: it marks only your turn.');
    castHeld();
    expect((await sheet.history())[0]).toBe('Cast Searing Bolt (no slot)');
  });

  it('keeps a running concentration spell plain: its dice are paid for', async () => {
    const doc = wizard();
    doc.spellcasting['mage|tst']?.known.push(ref('Moon Shaft'));
    doc.spellcasting['mage|tst']?.prepared.push(ref('Moon Shaft'));
    doc.play.slotsSpent = [4, 2, 0, 0, 0, 0, 0, 0, 0];
    doc.play.concentratingOn = { label: 'Moon Shaft', level: 2 };
    await renderSheet(doc, { extra: spells });

    const [shaft] = playSpellRows('Moon Shaft');
    if (shaft === undefined) throw new Error('no Moon Shaft row');
    expect(muted(within(shaft).getByRole('button', { name: '2d10' }))).toBe(false);
    // The rest of the card, with no slot left, does read muted.
    expect(mutedNamed('Cast · 2d6')).toBe(true);
  });

  it('keeps a running concentration attack spell bare and plain', async () => {
    const doc = wizard();
    doc.spellcasting['mage|tst']?.known.push(ref('Moon Lance'));
    doc.spellcasting['mage|tst']?.prepared.push(ref('Moon Lance'));
    doc.play.slotsSpent = [4, 2, 0, 0, 0, 0, 0, 0, 0];
    doc.play.concentratingOn = { label: 'Moon Lance', level: 2 };
    await renderSheet(doc, { extra: spells });

    const [lance] = playSpellRows('Moon Lance');
    if (lance === undefined) throw new Error('no Moon Lance row');
    // Its attack spends nothing more, so it says no Cast and never mutes.
    expect(muted(within(lance).getByRole('button', { name: 'Atk +5' }))).toBe(false);
    expect(mutedNamed('Cast · Atk +5')).toBe(true);
  });

  // A Mage 1 beside a Pactcaster 3, its two level 1 slots spent.
  const hexed = (pactSpent: number) => {
    const doc = testCharacter('Hex', [classEntry('Mage', 1), classEntry('Pactcaster', 3)], {
      int: 14,
      cha: 16,
    });
    doc.spellcasting = {
      'mage|tst': { known: [ref('Steady Gaze')], prepared: [ref('Steady Gaze')] },
      'pactcaster|tst': { known: [ref('Steady Gaze')], prepared: [] },
    };
    doc.play.slotsSpent = [2, 0, 0, 0, 0, 0, 0, 0, 0];
    doc.play.pactSlotsSpent = pactSpent;
    return doc;
  };

  it("keeps a Mage's row of a spell plain while a pact slot is left, as the multiclass rule lets it pay", async () => {
    await renderSheet(hexed(0), { extra: spells });
    expect(left('Pact slot')).toBe(2);
    expect(mutedNamed('Cast Steady Gaze as Mage')).toBe(false);
    expect(mutedNamed('Cast Steady Gaze as Pactcaster')).toBe(false);

    // With its own slots gone, the Mage's cast starts on the pact slot and spends it.
    press('Cast Steady Gaze as Mage');
    expect(castNote()).toBe('Spends a pact slot (2nd level).');
    castHeld();
    expect(left('Pact slot')).toBe(1);
  });

  it("mutes every class's row of a spell once the pact slots are gone too", async () => {
    await renderSheet(hexed(2), { extra: spells });
    expect(mutedNamed('Cast Steady Gaze as Mage')).toBe(true);
    expect(mutedNamed('Cast Steady Gaze as Pactcaster')).toBe(true);
  });

  it('keeps a Mystic Arcanum row plain until the arcanum is cast', async () => {
    const farStep: DataEntity = {
      name: 'Far Step',
      source: 'TST',
      level: 6,
      school: 'C',
      time: [{ number: 1, unit: 'action' }],
      entries: ['You step away.'],
    };
    const doc = testCharacter('Hex', [classEntry('Pactcaster', 11)], { cha: 16 });
    doc.spellcasting = { 'pactcaster|tst': { known: [ref('Far Step')], prepared: [] } };
    await renderSheet(doc, { extra: { spell: [farStep] } });
    // Its pact slots are 5th level: only the arcanum casts a 6th-level spell.
    expect(mutedNamed('Cast Far Step')).toBe(false);

    press('Cast Far Step');
    expect(castNote()).toBe('Spends your 6th-level Mystic Arcanum.');
    castHeld();
    expect(mutedNamed('Cast Far Step')).toBe(true);
  });

  it('keeps Sorcery Points a way to pay, and mutes once they are gone too', async () => {
    const doc = sorcerer();
    doc.play.slotsSpent = [4, 3, 2, 0, 0, 0, 0, 0, 0];
    await renderSheet(doc);
    expect(left('Sorcery Points use')).toBe(5);
    expect(mutedNamed('Cast · 2d6')).toBe(false);

    press('Sorcery Points use 5');
    expect(left('Sorcery Points use')).toBe(0);
    expect(mutedNamed('Cast · 2d6')).toBe(true);
  });

  it("keeps a class row plain while a grant's use casts the spell, and never mutes an at-will grant", async () => {
    // The world's feat grants two Searing Bolts a day; this one, Aid at will.
    const aidTouched: DataEntity = {
      name: 'Aid Touched',
      source: 'TST',
      additionalSpells: [{ ability: 'wis', innate: { _: { will: ['aid|tst'] } } }],
      entries: ['You carry a little aid.'],
    };
    const doc = wizard();
    doc.feats = [
      { ref: { name: 'Spark Touched', source: 'TST' }, instanceId: 'f1' },
      { ref: { name: 'Aid Touched', source: 'TST' }, instanceId: 'f2' },
    ];
    doc.play.slotsSpent = [4, 2, 0, 0, 0, 0, 0, 0, 0];
    await renderSheet(doc, { extra: { ...spells, feat: [aidTouched] } });

    const [bolt] = playSpellRows('Searing Bolt');
    if (bolt === undefined) throw new Error('no Searing Bolt row');
    expect(muted(within(bolt).getByRole('button', { name: 'Cast · 2d6' }))).toBe(false);
    // Spells with no use left to borrow do read muted.
    expect(mutedNamed('Cast · Atk +5')).toBe(true);
    // An at-will grant has no class block: it casts at once, for nothing. (Its
    // name is the data's, lowercase.)
    expect(mutedNamed('Cast aid')).toBe(false);
  });
});

describe('a ritual or an item charge left to cast with (PR 21)', () => {
  /** A dice-free ritual that concentrates, so it casts from its Cast button. */
  const ritual = (name: string): DataEntity => ({
    name,
    source: 'TST',
    level: 1,
    school: 'D',
    time: [{ number: 1, unit: 'action' }],
    duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
    meta: { ritual: true },
    entries: [`${name}.`],
  });
  /** The test world's Mage as a wizard: a spellbook, and Ritual Casting in its Spellcasting. */
  const wizardWorld = {
    spell: [ritual('Sense Magic'), ritual('Read Runes')],
    class: [
      {
        name: 'Mage',
        source: 'TST',
        hd: { number: 1, faces: 6 },
        proficiency: ['int', 'wis'],
        casterProgression: 'full',
        spellcastingAbility: 'int',
        cantripProgression: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
        preparedSpells: '<$level$> + <$int_mod$>',
        spellsKnownProgressionFixed: [6, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
        classFeatures: ['Spellcasting|Mage|TST|1'],
      },
    ],
    classFeature: [
      {
        name: 'Spellcasting',
        source: 'TST',
        className: 'Mage',
        classSource: 'TST',
        level: 1,
        entries: [
          'You cast spells.',
          { type: 'entries', name: 'Ritual Casting', entries: ['From your spellbook.'] },
        ],
      },
    ],
  } satisfies Record<string, DataEntity[]>;

  it('keeps a prepared ritual and a ritual cast only as one plain with every slot spent', async () => {
    const doc = testCharacter('Lyra', [classEntry('Mage', 3)], { int: 16 });
    doc.spellcasting = {
      'mage|tst': {
        known: [ref('Sense Magic'), ref('Read Runes'), ref('Searing Bolt')],
        prepared: [ref('Sense Magic'), ref('Searing Bolt')],
      },
    };
    doc.play.slotsSpent = [4, 2, 0, 0, 0, 0, 0, 0, 0];
    await renderSheet(doc, { extra: wizardWorld });

    expect(screen.getByRole('img', { name: 'Ritual only' })).toBeTruthy();
    expect(mutedNamed('Cast Sense Magic')).toBe(false);
    expect(mutedNamed('Cast Read Runes')).toBe(false);
    expect(mutedNamed('Cast · 2d6')).toBe(true);
    press('Cast Sense Magic');
    expect(castTiles().at(-1)).toBe('Ritual · level 1, no slot');
  });

  it("keeps a class row plain while an item's charges cast the spell", async () => {
    const cure: DataEntity = {
      name: 'Cure Wounds',
      source: 'TST',
      level: 1,
      school: 'A',
      time: [{ number: 1, unit: 'action' }],
      entries: ['A creature you touch regains {@dice 1d8} hit points.'],
    };
    const staff: DataEntity = {
      name: 'Staff of Healing',
      source: 'XDMG',
      type: 'ST|XDMG',
      rarity: 'rare',
      reqAttune: 'by a Bard, Cleric, or Druid',
      entries: ['This staff has 10 charges.'],
    };
    const doc = testCharacter('Quill', [classEntry('Mage', 3)], { int: 16 });
    doc.spellcasting = {
      'mage|tst': { known: [ref('Cure Wounds')], prepared: [ref('Cure Wounds')] },
    };
    doc.equipment = [
      {
        id: 's1',
        ref: { name: 'Staff of Healing', source: 'XDMG' },
        qty: 1,
        equipped: true,
        attuned: true,
      },
    ];
    doc.play.slotsSpent = [4, 2, 0, 0, 0, 0, 0, 0, 0];
    await renderSheet(doc, { extra: { spell: [cure], item: [staff] } });

    const [row] = playSpellRows('Cure Wounds');
    if (row === undefined) throw new Error('no Cure Wounds row');
    expect(muted(within(row).getByRole('button', { name: 'Cast · 1d8' }))).toBe(false);
  });
});
