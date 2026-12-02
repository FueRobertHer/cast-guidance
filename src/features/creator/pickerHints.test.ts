import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import type { EffectOrigin } from '@/engine/types';
import {
  collapseDragonbornVersions,
  makeBackgroundBlurb,
  makeSubclassBlurb,
  raceBlurb,
  subclassBlurbText,
} from './pickerHints';

const CRIMINAL = {
  name: 'Criminal',
  source: 'TST',
  skillProficiencies: [{ deception: true, stealth: true, 'sleight of hand': true }],
} as Entity;

const ROGUE: EffectOrigin = { label: 'Rogue', uid: 'rogue|tst', type: 'class' };
const ELF: EffectOrigin = { label: 'Elf', uid: 'elf|tst', type: 'race' };

describe('makeBackgroundBlurb', () => {
  it('lists the fixed skills, named as the sheet names them', () => {
    expect(makeBackgroundBlurb()(CRIMINAL)).toBe('Skills: Deception, Stealth, Sleight of Hand');
  });

  it('says which of them the character already has, and from what', () => {
    const blurb = makeBackgroundBlurb({
      Stealth: { sourcesBesideBackground: [ROGUE] },
      Deception: { sourcesBesideBackground: [ELF, ROGUE] },
      'Sleight of Hand': { sourcesBesideBackground: [] },
    });
    expect(blurb(CRIMINAL)).toBe(
      'Skills: Deception, Stealth, Sleight of Hand · Deception already from Elf (species) and Rogue (class) · Stealth already from Rogue (class)',
    );
  });

  it('has nothing to say about a background without fixed skills', () => {
    const scholar = {
      name: 'Scholar',
      source: 'TST',
      skillProficiencies: [{ choose: { from: ['arcana', 'history'], count: 2 } }],
    } as Entity;
    expect(makeBackgroundBlurb()(scholar)).toBeUndefined();
  });
});

describe('collapseDragonbornVersions', () => {
  const dragonbornBase = { name: 'Dragonborn', source: 'XPHB' } as Entity;
  const dragonbornColors = ['Black', 'Blue', 'Brass', 'Red', 'White'].map(
    (c) => ({ name: `Dragonborn (${c})`, source: 'XPHB', _versionOf: 'dragonborn|xphb' }) as Entity,
  );
  const ftdChromaticBase = { name: 'Dragonborn (Chromatic)', source: 'FTD' } as Entity;
  const ftdChromaticRed = {
    name: 'Dragonborn (Chromatic; Red)',
    source: 'FTD',
    _versionOf: 'dragonborn (chromatic)|ftd',
  } as Entity;
  const goliathBase = { name: 'Goliath', source: 'XPHB' } as Entity;
  const goliathCloud = {
    name: 'Goliath; Cloud Giant Ancestry',
    source: 'XPHB',
    _versionOf: 'goliath|xphb',
  } as Entity;

  it('hides expanded Dragonborn colour _versions when the base Dragonborn is present', () => {
    const all = [
      dragonbornBase,
      ...dragonbornColors,
      ftdChromaticBase,
      ftdChromaticRed,
      goliathBase,
      goliathCloud,
    ];
    const collapsed = collapseDragonbornVersions(all);
    expect(collapsed.map((e) => e.name)).toEqual([
      'Dragonborn',
      'Dragonborn (Chromatic)',
      'Goliath',
      'Goliath; Cloud Giant Ancestry',
    ]);
  });

  it('keeps a colour version if it is the character’s currently selected race', () => {
    const all = [dragonbornBase, ...dragonbornColors];
    const collapsed = collapseDragonbornVersions(all, {
      name: 'Dragonborn (Red)',
      source: 'XPHB',
    });
    expect(collapsed.map((e) => e.name)).toEqual(['Dragonborn', 'Dragonborn (Red)']);
  });

  it('keeps colour versions when no base Dragonborn is in the list', () => {
    expect(collapseDragonbornVersions(dragonbornColors).map((e) => e.name)).toEqual(
      dragonbornColors.map((e) => e.name),
    );
  });
});

describe('subclassBlurbText', () => {
  it("takes a 2024 subclass's tagline", () => {
    expect(
      subclassBlurbText([
        '{@i Augment Physical Might with Psionic Power}',
        'Psi Warriors awaken the power of their minds.',
      ]),
    ).toBe('Augment Physical Might with Psionic Power');
  });

  it("skips a printing's level line for the first sentence after it", () => {
    expect(
      subclassBlurbText([
        '{@i 3rd-level Path of the Giant feature}',
        'Barbarians who walk this path draw on the primal forces of giants. They grow.',
      ]),
    ).toBe('Barbarians who walk this path draw on the primal forces of giants.');
  });

  it('takes a leading quote, so the text after it does not start mid-thought', () => {
    expect(
      subclassBlurbText([
        {
          type: 'quote',
          entries: ['The worthy shall hone a strong body that can withstand the afterlife.'],
        },
        'It falls to Rhonas to instill this teaching in those who would enter the afterlife.',
      ]),
    ).toBe('The worthy shall hone a strong body that can withstand the afterlife.');
  });

  it('lets a short first sentence take the next', () => {
    expect(
      subclassBlurbText([
        'War has many manifestations. It can make heroes of ordinary people. It can be desperate and horrific, with acts of cruelty and cowardice making a mockery of the soldiers.',
      ]),
    ).toBe('War has many manifestations. It can make heroes of ordinary people.');
  });

  it('cuts one long sentence at a word, never mid-word', () => {
    const long = `${'Words that run on '.repeat(12)}to the end.`;
    const blurb = subclassBlurbText([long]) ?? '';
    expect(blurb.endsWith('…')).toBe(true);
    expect(blurb.length).toBeLessThanOrEqual(160);
    const kept = blurb.slice(0, -1);
    expect(long.startsWith(kept)).toBe(true);
    expect(long.charAt(kept.length)).toBe(' ');
  });

  it('reads the tags as text', () => {
    expect(subclassBlurbText(['You wield {@spell fire bolt} at will. More.'])).toBe(
      'You wield fire bolt at will. More.',
    );
  });

  it('has nothing to say about no text', () => {
    expect(subclassBlurbText(undefined)).toBeUndefined();
    expect(subclassBlurbText([])).toBeUndefined();
  });
});

describe('makeSubclassBlurb', () => {
  it('reads the feature named for the subclass, not another granted at the same level', () => {
    const feature = (name: string, entries: unknown[]) =>
      ({
        name,
        level: 3,
        className: 'Fighter',
        subclassShortName: 'Psi Warrior',
        subclassSource: 'TCE',
        entries,
      }) as Entity;
    const features = [
      feature('Protective Field', ['When you or another creature takes damage, you can react.']),
      feature('Psi Warrior', ['Awake to the psionic power within, you strike with your mind.']),
    ];
    const registry = { byType: (t: string) => (t === 'subclassFeature' ? features : []) };
    const sub = {
      name: 'Psi Warrior',
      shortName: 'Psi Warrior',
      className: 'Fighter',
      source: 'TCE',
    } as Entity;
    expect(makeSubclassBlurb(registry)(sub)).toBe(
      'Awake to the psionic power within, you strike with your mind.',
    );
  });
});

describe('raceBlurb', () => {
  it('signs a lowered score with a minus, not "+-"', () => {
    const skeleton = { name: 'Skeleton', source: 'DMG', ability: [{ dex: 2, int: -4 }] } as Entity;
    expect(raceBlurb(skeleton)).toBe('+2 DEX, −4 INT');
  });
});
