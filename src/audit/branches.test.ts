import { describe, expect, it } from 'vitest';
import type { Entity } from '../data5e/copyMod';
import { normalizeDataset } from '../data5e/normalize';
import { BRANCH_SET, branchNames, branchSubjects, findBranchBlocks } from './branches';

const registry = (files: Record<string, unknown>) =>
  normalizeDataset(new Map(Object.entries(files)));

describe('findBranchBlocks', () => {
  it('flags a two-name block whose prose does not say it is a choice', () => {
    const reg = registry({
      'class/class-druid.json': {
        subclass: [
          {
            name: 'Circle of Test',
            source: 'HB',
            additionalSpells: [
              { name: 'Arctic', prepared: { '3': ['hold person'] } },
              { name: 'Coast', prepared: { '3': ['mirror image'] } },
            ],
          },
        ],
      },
    });
    expect(findBranchBlocks(reg)).toEqual([
      {
        uid: 'circle of test|hb',
        key: 'subclass',
        names: ['Arctic', 'Coast'],
        choiceWording: false,
      },
    ]);
  });

  it('marks a block whose own prose offers the choice', () => {
    const reg = registry({
      'feats.json': {
        feat: [
          {
            name: 'Test Initiate',
            source: 'HB',
            entries: [{ type: 'entries', entries: ['Pick one of the colleges below.'] }],
            additionalSpells: [
              { name: 'Lorehold', known: { _: ['light'] } },
              { name: 'Prismari', known: { _: ['fire bolt'] } },
              { name: 'Prismari', known: { _: ['prestidigitation'] } },
            ],
          },
        ],
      },
    });
    expect(findBranchBlocks(reg)).toEqual([
      {
        uid: 'test initiate|hb',
        key: 'feat',
        names: ['Lorehold', 'Prismari'],
        choiceWording: true,
      },
    ]);
  });

  it('reads prose a _copy brought in, as the app does', () => {
    // Raw, the copy's entries are only inside `_copy`; the registry has them.
    const reg = registry({
      'races.json': {
        race: [
          { name: 'Elf', source: 'PHB', entries: ['Choose a lineage from the table.'] },
          {
            name: 'Elf',
            source: 'HB',
            _copy: { name: 'Elf', source: 'PHB' },
            additionalSpells: [{ name: 'Lorwyn' }, { name: 'Shadowmoor' }],
          },
        ],
      },
    });
    expect(findBranchBlocks(reg)).toEqual([
      { uid: 'elf|hb', key: 'race', names: ['Lorwyn', 'Shadowmoor'], choiceWording: true },
    ]);
  });

  it('ignores single-name and unnamed blocks', () => {
    const reg = registry({
      'feats.json': {
        feat: [
          {
            name: 'Fey Touched',
            source: 'HB',
            additionalSpells: [{ name: 'Only', known: { _: ['misty step'] } }, { known: {} }],
          },
          { name: 'Unnamed', source: 'HB', additionalSpells: [{ known: {} }, { name: '' }] },
          { name: 'None', source: 'HB' },
        ],
      },
    });
    expect(findBranchBlocks(reg)).toEqual([]);
  });
});

describe('branchNames', () => {
  it('keeps distinct non-empty string names in file order', () => {
    const block: Entity[] = [
      { name: 'B' },
      { name: 'A' },
      { name: 'B' },
      { name: 3 },
      { name: '' },
    ];
    expect(branchNames([...block, null, 'x'])).toEqual(['B', 'A']);
    expect(branchNames(undefined)).toEqual([]);
  });
});

describe('branchSubjects', () => {
  const reg = registry({
    'class/class-druid.json': {
      subclass: [
        {
          name: 'Circle of Test',
          shortName: 'Test',
          source: 'HB',
          className: 'Druid',
          classSource: 'HB',
          additionalSpells: [
            { name: 'Arctic', prepared: { '3': ['hold person'] } },
            { name: 'Coast', prepared: { '3': ['mirror image'] } },
          ],
        },
      ],
      subclassFeature: [
        {
          name: 'Circle Spells',
          source: 'HB',
          className: 'Druid',
          classSource: 'HB',
          subclassShortName: 'Test',
          subclassSource: 'HB',
          level: 3,
          entries: ['Your home terrain, Arctic or Coast, sets your circle spells.'],
        },
        {
          name: 'Unrelated',
          source: 'HB',
          className: 'Druid',
          classSource: 'HB',
          subclassShortName: 'Test',
          subclassSource: 'HB',
          level: 6,
          entries: ['You hum quietly.'],
        },
      ],
    },
    'feats.json': {
      feat: [
        {
          name: 'Worded',
          source: 'HB',
          entries: ['Choose one list.'],
          additionalSpells: [
            { name: 'A', known: { _: ['light'] } },
            { name: 'B', known: { _: ['mending'] } },
          ],
        },
      ],
    },
  });

  it('asks only about unworded blocks, with the subclass features that name a branch', () => {
    const subjects = branchSubjects(reg);
    expect(subjects.map((s) => s.label)).toEqual(['subclass circle of test|hb [Arctic, Coast]']);
    expect(subjects[0]?.state).toBe(
      'Circle of Test\nNamed options: Arctic; Coast\nYour home terrain, Arctic or Coast, sets your circle spells.',
    );
    expect(subjects[0]?.block).toEqual(
      findBranchBlocks(reg).find((b) => b.uid === 'circle of test|hb'),
    );
    expect(BRANCH_SET.questions.map((q) => q.id)).toEqual(['choice']);
  });
});
