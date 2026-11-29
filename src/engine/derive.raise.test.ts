import { describe, expect, it } from 'vitest';
import { makeTestContext } from '../../tests-fixtures/testWorld';
import { deriveSheet } from './derive';
import { type CharacterDoc, type ChoicePrompt, type DerivedSheet, newCharacterDoc } from './types';

/**
 * A pick that raises ability scores carries what each score becomes, so its
 * card can say "15 → 16" before it is confirmed (`AbilityRaise`).
 */
const ctx = makeTestContext();

const ASI = 'class:warrior|tst:asi:4';

/** A level-4 Warrior who has taken the Ability Score Improvement, its scores still to pick. */
function warrior(): CharacterDoc {
  const doc = newCharacterDoc('w', 'W', 'test-tag');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 15, dex: 14, con: 19, int: 10, wis: 12, cha: 8 };
  doc.classes = [
    {
      ref: { name: 'Warrior', source: 'TST' },
      subclass: { name: 'Path of Tests', source: 'TST' },
      levels: 4,
      hp: ['avg', 'avg', 'avg', 'avg'],
    },
  ];
  doc.choices = { [ASI]: 'asi' };
  return doc;
}

function prompt(sheet: DerivedSheet, id: string): ChoicePrompt | undefined {
  return [...sheet.pending, ...sheet.resolvedChoices.map((r) => r.prompt)].find((p) => p.id === id);
}

describe('deriveSheet: what an ability pick leaves each score at', () => {
  it('gives an ASI each score with +0, +1 and +2 from it, held to 20', () => {
    const asi = prompt(deriveSheet(warrior(), ctx), `${ASI}:abilities`);
    expect(asi?.raise?.amounts).toEqual([1, 1]);
    expect(asi?.raise?.scores?.str).toEqual([15, 16, 17]);
    expect(asi?.raise?.scores?.con).toEqual([19, 20, 20]);
    expect(asi?.raise?.scores?.cha).toEqual([8, 9, 10]);
  });

  it('reads a made pick without its own bonuses, as one still to make', () => {
    const doc = warrior();
    doc.choices[`${ASI}:abilities`] = ['str', 'str'];
    const sheet = deriveSheet(doc, ctx);
    expect(sheet.abilities.str.value).toBe(17);
    expect(sheet.resolvedChoices.some((r) => r.prompt.id === `${ASI}:abilities`)).toBe(true);
    expect(prompt(sheet, `${ASI}:abilities`)?.raise?.scores?.str).toEqual([15, 16, 17]);
  });

  it('reads half a pick without its own half too', () => {
    const doc = warrior();
    doc.choices[`${ASI}:abilities`] = ['str'];
    const sheet = deriveSheet(doc, ctx);
    expect(sheet.abilities.str.value).toBe(16);
    expect(prompt(sheet, `${ASI}:abilities`)?.raise?.scores?.str).toEqual([15, 16, 17]);
  });

  it('counts the rest of the build, such as a species bonus', () => {
    const doc = warrior();
    doc.race = { name: 'Testfolk', source: 'TST' }; // +2 DEX, +1 WIS
    const asi = prompt(deriveSheet(doc, ctx), `${ASI}:abilities`);
    expect(asi?.raise?.scores?.dex).toEqual([16, 17, 18]);
    expect(asi?.raise?.scores?.wis).toEqual([13, 14, 15]);
  });

  it('keeps a score set by hand, since the pick will not change it', () => {
    const doc = warrior();
    doc.overrides = { 'ability.str': { value: 18 } };
    const asi = prompt(deriveSheet(doc, ctx), `${ASI}:abilities`);
    expect(asi?.raise?.scores?.str).toEqual([18, 18, 18]);
  });

  it('leaves out what is in play: a potion is not what the build gives', () => {
    const doc = warrior();
    doc.play.activeEffects = [
      {
        id: 'fx',
        name: 'Potion of Hill Giant Strength',
        parts: [{ kind: 'abilityMin', ability: 'str', min: 21 }],
      },
    ];
    const sheet = deriveSheet(doc, ctx);
    expect(sheet.abilities.str.value).toBe(21);
    expect(prompt(sheet, `${ASI}:abilities`)?.raise?.scores?.str).toEqual([15, 16, 17]);
  });

  it('leaves out a bonus held only while a state holds', () => {
    const doc = warrior();
    doc.customEffects = [
      {
        origin: { label: 'Bare Might', uid: 'custom|bare might', type: 'custom' },
        kind: 'abilityBonus',
        ability: 'str',
        amount: 2,
        while: [{ state: 'noArmor' }],
      },
    ];
    const sheet = deriveSheet(doc, ctx);
    expect(sheet.abilities.str.value).toBe(17);
    expect(prompt(sheet, `${ASI}:abilities`)?.raise?.scores?.str).toEqual([15, 16, 17]);
  });

  it("gives a weighted background's bonuses by pick", () => {
    const doc = warrior();
    doc.background = { name: 'Modern Scholar', source: 'TS2' };
    const sheet = deriveSheet(doc, ctx);
    const weighted = sheet.pending.find((p) => p.kind === 'abilityWeighted');
    expect(weighted?.raise?.amounts).toEqual([2, 1]);
    // One pick per ability, so the most it adds is the larger weight.
    expect(weighted?.raise?.scores?.int).toEqual([10, 11, 12]);
  });

  it('marks no other pick as raising a score', () => {
    const sheet = deriveSheet(warrior(), ctx);
    const others = [...sheet.pending, ...sheet.resolvedChoices.map((r) => r.prompt)].filter(
      (p) => p.id !== `${ASI}:abilities`,
    );
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((p) => p.raise === undefined)).toBe(true);
  });
});
