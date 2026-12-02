import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import type { EffectOrigin } from '@/engine/types';
import { collapseDragonbornVersions, makeBackgroundBlurb } from './pickerHints';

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
