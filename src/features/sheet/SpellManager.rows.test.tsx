// @vitest-environment jsdom
// Review item 3: the spell list says what each spell is (school, casting
// time, range) without opening it, marks a spell the character already has
// from elsewhere (a species' cantrip), and counts a spellbook against its size.
import 'fake-indexeddb/auto';
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataEntity } from '@/engine/types';
import {
  chooseSpells,
  classEntry,
  HARNESS_TIMEOUT,
  renderSheet,
  resetSheetHarness,
  sorcerer,
  spellBlock,
  testCharacter,
} from '../../../tests-fixtures/sheetHarness';
import { spellbookSize, spellRowFacts } from './SpellManager';

vi.mock('@/data5e/loader', () =>
  import('../../../tests-fixtures/sheetHarnessMocks').then((m) => m.loaderStub),
);
vi.mock('@/app/AppShell', () =>
  import('../../../tests-fixtures/sheetHarnessMocks').then((m) => m.appShellStub),
);

vi.setConfig({ testTimeout: HARNESS_TIMEOUT });

afterEach(resetSheetHarness);

describe('spellRowFacts', () => {
  it('says school, casting time, range, ritual and concentration, as far as the data goes', () => {
    expect(
      spellRowFacts({
        name: 'Bolt',
        source: 'TST',
        school: 'V',
        time: [{ number: 1, unit: 'bonus' }],
        range: { type: 'point', distance: { type: 'feet', amount: 120 } },
        duration: [{ type: 'timed', concentration: true }],
      }),
    ).toBe('Evocation · 1 bonus action · 120 feet · Concentration');
    expect(
      spellRowFacts({
        name: 'Alarm',
        source: 'TST',
        school: 'A',
        time: [{ number: 1, unit: 'minute' }],
        range: { type: 'point', distance: { type: 'feet', amount: 30 } },
        meta: { ritual: true },
      }),
    ).toBe('Abjuration · 1 minute · 30 feet · Ritual');
    expect(
      spellRowFacts({
        name: 'Detect Magic',
        source: 'TST',
        school: 'D',
        time: [{ number: 1, unit: 'action' }],
        range: { distance: { type: 'self' } },
        meta: { ritual: true },
        duration: [
          { type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true },
        ],
      }),
    ).toBe('Divination · 1 action · Self · Ritual · Concentration');
    expect(spellRowFacts({ name: 'Bare', source: 'TST', school: 'D' })).toBe('Divination');
    // Units read as a phrase, and a range's word is capitalized like Self.
    expect(
      spellRowFacts({
        name: 'Long',
        source: 'TST',
        time: [{ number: 10, unit: 'minute' }],
        range: { type: 'special' },
      }),
    ).toBe('10 minutes · Special');
    expect(
      spellRowFacts({
        name: 'Far',
        source: 'TST',
        time: [{ number: 1, unit: 'hour' }],
        range: { type: 'point', distance: { type: 'miles', amount: 1 } },
      }),
    ).toBe('1 hour · 1 mile');
    expect(spellRowFacts({ name: 'Nothing', source: 'TST' })).toBe('');
  });
});

describe('spellbookSize', () => {
  it('adds up the spells each level writes in (6, then 2 a level)', () => {
    const wizard = [6, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2];
    expect(spellbookSize(wizard, 1)).toBe(6);
    expect(spellbookSize(wizard, 3)).toBe(10);
    expect(spellbookSize(wizard, 20)).toBe(44);
    expect(spellbookSize(undefined, 3)).toBeUndefined();
    expect(spellbookSize(wizard, undefined)).toBeUndefined();
  });
});

/** A wizard-shaped class as the data has it: 6 spells at level 1, then 2 a level. */
const scribe: DataEntity = {
  name: 'Scribe',
  source: 'TST',
  hd: { number: 1, faces: 6 },
  casterProgression: 'full',
  spellcastingAbility: 'int',
  preparedSpells: '<$level$> + <$int_mod$>',
  spellsKnownProgressionFixed: [6, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  classFeatures: [],
};

describe('the spell list rows', () => {
  it('gives each spell its facts (including Ritual and Concentration) and guards granted cantrips', async () => {
    const doc = sorcerer(1);
    doc.race = { name: 'Testfolk', source: 'TST' };
    // Testfolk's grant written with no book, as real data often has it.
    const testfolk = {
      name: 'Testfolk',
      source: 'TST',
      additionalSpells: [
        {
          ability: 'wis',
          known: { _: ['guidance'] },
          innate: { _: { daily: { '1': ['searing bolt'] } } },
        },
      ],
    };
    const detectMagic: DataEntity = {
      name: 'Detect Magic',
      source: 'TST',
      level: 1,
      school: 'D',
      time: [{ number: 1, unit: 'action' }],
      range: { distance: { type: 'self' } },
      meta: { ritual: true },
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
      entries: ['You sense the presence of magic.'],
    };
    doc.spellcasting = { 'sorcerer|tst': { known: [], prepared: [] } };
    await renderSheet(doc, {
      path: 'spells',
      extra: { race: [testfolk], spell: [detectMagic] },
      lists: {
        'Guidance|TST': ['Sorcerer'],
        'Searing Bolt|TST': ['Sorcerer'],
        'Detect Magic|TST': ['Sorcerer'],
      },
    });
    await chooseSpells();

    expect(screen.getByText('Evocation · 1 action')).toBeTruthy();
    expect(screen.getByText('Divination · 1 action · Self · Ritual · Concentration')).toBeTruthy();
    // Granted cantrip: From Testfolk explains it is already yours, and Learn is hidden
    // so the player cannot accidentally burn a cantrip pick on a duplicate.
    const badges = screen.getAllByText('From Testfolk');
    expect(badges).toHaveLength(2);
    expect(badges[0]?.getAttribute('title')).toMatch(/^Already yours from Testfolk\./);
    expect(screen.queryByRole('button', { name: 'Learn Guidance' })).toBeNull();
    // Granted leveled spell still offers Learn so the player can cast it with class slots.
    expect(screen.getByRole('button', { name: 'Learn Searing Bolt' })).toBeTruthy();
  });

  it('keeps Known enabled on a granted cantrip already in known so it can be unlearned', async () => {
    const doc = sorcerer(1);
    doc.race = { name: 'Testfolk', source: 'TST' };
    const testfolk = {
      name: 'Testfolk',
      source: 'TST',
      additionalSpells: [{ ability: 'wis', known: { _: ['guidance'] } }],
    };
    doc.spellcasting = {
      'sorcerer|tst': { known: [{ name: 'Guidance', source: 'TST' }], prepared: [] },
    };
    await renderSheet(doc, {
      path: 'spells',
      extra: { race: [testfolk] },
      lists: { 'Guidance|TST': ['Sorcerer'] },
    });
    await chooseSpells();

    const toggle = screen.getByRole('button', { name: 'Learn Guidance' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.textContent).toBe('Known');
    fireEvent.click(toggle);
    expect(screen.queryByRole('button', { name: 'Learn Guidance' })).toBeNull();
    expect(screen.getByText('From Testfolk')).toBeTruthy();
  });

  it('counts a spellbook against what it holds at the class level', async () => {
    const doc = testCharacter('Quill', [classEntry('Scribe', 3)], { int: 14 });
    doc.spellcasting = {
      'scribe|tst': { known: [{ name: 'Searing Bolt', source: 'TST' }], prepared: [] },
    };
    await renderSheet(doc, {
      extra: { class: [scribe] },
      path: 'spells',
      lists: { 'Searing Bolt|TST': ['Scribe'] },
    });
    await chooseSpells();
    expect(spellBlock('Scribe').counters).toContain('spellbook 1/10');
  });

  it('shows only Learn for known and 2014 pact casters, never Prepare', async () => {
    const doc = testCharacter('Hex', [classEntry('Sorcerer', 1), classEntry('Pactcaster', 1)], {
      cha: 16,
    });
    await renderSheet(doc, {
      path: 'spells',
      lists: {
        'Searing Bolt|TST': ['Sorcerer'],
        'Quick Bolt|TST': ['Pactcaster'],
      },
    });
    await chooseSpells();

    expect(screen.getByRole('button', { name: 'Learn Searing Bolt' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Prepare Searing Bolt' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Learn Quick Bolt' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Prepare Quick Bolt' })).toBeNull();
  });

  it('shows only Prepare for prepared casters on leveled spells, keeping Known only to unlearn an unprepared spell', async () => {
    const doc = testCharacter('Cleric', [classEntry('Mage', 1)], { int: 14 });
    await renderSheet(doc, {
      path: 'spells',
      lists: { 'Guidance|TST': ['Mage'], 'Searing Bolt|TST': ['Mage'] },
    });
    await chooseSpells();

    // Cantrip still uses Learn alone.
    expect(screen.getByRole('button', { name: 'Learn Guidance' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Prepare Guidance' })).toBeNull();

    // Unpicked leveled spell: only Prepare, no redundant Learn.
    expect(screen.getByRole('button', { name: 'Prepare Searing Bolt' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Learn Searing Bolt' })).toBeNull();

    // Preparing it keeps a single Prepared button.
    fireEvent.click(screen.getByRole('button', { name: 'Prepare Searing Bolt' }));
    expect(
      screen.getByRole('button', { name: 'Prepare Searing Bolt' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.queryByRole('button', { name: 'Learn Searing Bolt' })).toBeNull();

    // Unpreparing leaves it in known, so Known appears so it can be unlearned.
    fireEvent.click(screen.getByRole('button', { name: 'Prepare Searing Bolt' }));
    expect(screen.getByRole('button', { name: 'Learn Searing Bolt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Prepare Searing Bolt' })).toBeTruthy();
  });

  it('keeps both Learn and Prepare on leveled spells for spellbook casters', async () => {
    const doc = testCharacter('Quill', [classEntry('Scribe', 1)], { int: 14 });
    await renderSheet(doc, {
      extra: { class: [scribe] },
      path: 'spells',
      lists: { 'Guidance|TST': ['Scribe'], 'Searing Bolt|TST': ['Scribe'] },
    });
    await chooseSpells();

    expect(screen.getByRole('button', { name: 'Learn Guidance' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Prepare Guidance' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Learn Searing Bolt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Prepare Searing Bolt' })).toBeTruthy();
  });
});
