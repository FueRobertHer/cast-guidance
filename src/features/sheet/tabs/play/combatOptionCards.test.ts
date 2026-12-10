// Play's Keep in mind card (plan PR 11b): a rule that grows by level is one line,
// at the step the character has reached. Extra Attack's line is the feature
// that gives the most attacks and says how many; the crit line is the tier the
// weapon attack rolls use.
import { describe, expect, it } from 'vitest';
import type { DerivedSheet, FeatureCard } from '@/engine/types';
import { COMBAT_CAPABILITIES } from '@/features/sheet/combatCapabilities';
import { combatOptionCards, hasCombatOptions } from './combatOptionCards';

const feature = (name: string, label = 'Fighter'): FeatureCard => ({
  name,
  origin: { label, uid: `${label.toLowerCase()}|phb`, type: 'class' },
  entries: [`${name}'s own text.`],
});

/** Each line as "Name: blurb". */
const lines = (features: FeatureCard[], actionKeys?: ReadonlySet<string>) =>
  combatOptionCards(features, actionKeys).map((c) => `${c.name}: ${c.blurb}`);

const FOUR = 'Attack four times whenever you take the Attack action.';

describe('combatOptionCards', () => {
  it("shows a 2014 Champion 20's Extra Attack (3) and Superior Critical, in either order", () => {
    const champion = [
      'Extra Attack',
      'Improved Critical',
      'Extra Attack (2)',
      'Superior Critical',
      'Extra Attack (3)',
    ].map((n) => feature(n));
    const want = [
      `Extra Attack (3): ${FOUR}`,
      `Superior Critical: ${COMBAT_CAPABILITIES['superior critical']}`,
    ];

    expect(lines(champion)).toEqual(want);
    expect(lines([...champion].reverse())).toEqual(want);
    // Tapped, it opens the step reached, not the 5th level's text.
    expect(combatOptionCards(champion)[0]?.entries).toEqual(["Extra Attack (3)'s own text."]);
  });

  it("shows a 2024 Fighter 20's Three Extra Attacks alone", () => {
    const fighter = ['Extra Attack', 'Two Extra Attacks', 'Three Extra Attacks'].map((n) =>
      feature(n),
    );
    expect(lines(fighter)).toEqual([`Three Extra Attacks: ${FOUR}`]);
  });

  it('shows Extra Attack once for two classes that each give it, from the first', () => {
    const cards = combatOptionCards([feature('Extra Attack', 'Paladin'), feature('Extra Attack')]);
    expect(cards.map((c) => `${c.origin}: ${c.blurb}`)).toEqual([
      'Paladin: Attack twice whenever you take the Attack action.',
    ]);
  });

  it('keeps each crit tier when it is the only one', () => {
    expect(lines([feature('Improved Critical')])).toEqual([
      `Improved Critical: ${COMBAT_CAPABILITIES['improved critical']}`,
    ]);
    expect(lines([feature('Superior Critical')])).toEqual([
      `Superior Critical: ${COMBAT_CAPABILITIES['superior critical']}`,
    ]);
  });

  it("puts the line in the first step's place, whatever comes between", () => {
    const fighter = [
      feature('Extra Attack'),
      feature('Improved Critical', 'Champion'),
      feature('Cunning Action', 'Rogue'),
      feature('Two Extra Attacks'),
    ];
    expect(combatOptionCards(fighter).map((c) => c.name)).toEqual([
      'Two Extra Attacks',
      'Improved Critical',
      'Cunning Action',
    ]);
  });

  it('leaves every other option as it was, in its place', () => {
    const rogueFighter = [
      feature('Cunning Action', 'Rogue'),
      feature('Extra Attack'),
      feature('Uncanny Dodge', 'Rogue'),
      feature('Extra Attack (2)'),
    ];
    expect(combatOptionCards(rogueFighter).map((c) => c.name)).toEqual([
      'Cunning Action',
      'Extra Attack (2)',
      'Uncanny Dodge',
    ]);
  });

  it("counts the attacks as This turn does, an invocation's included", () => {
    // Devouring Blade has no line of its own; the Attack action still gives three.
    expect(lines([feature('Extra Attack'), feature('Devouring Blade', 'Warlock')])).toEqual([
      'Extra Attack: Attack three times whenever you take the Attack action.',
    ]);
  });

  it('folds a step named with a pick into the one line', () => {
    // A feat with a pick is named for it: "Two Extra Attacks (Strength)".
    expect(
      lines([feature('Extra Attack'), feature('Two Extra Attacks (Strength)', 'Feat')]),
    ).toEqual([
      'Two Extra Attacks (Strength): Attack three times whenever you take the Attack action.',
    ]);
  });

  it('shows no lower crit tier when the one the rolls use is an action chip', () => {
    const champion = [feature('Improved Critical'), feature('Superior Critical')];
    expect(lines(champion, new Set(['superior critical']))).toEqual([]);
  });

  it('drops what is already an action chip', () => {
    const fighter = [feature('Extra Attack'), feature('Extra Attack (2)')];
    expect(lines(fighter, new Set(['extra attack']))).toEqual([]);
  });
});

// Plan PR 17: the tab leaves an empty Keep in mind out of the cards it reorders.
describe('hasCombatOptions', () => {
  const action = (label: string) =>
    ({ economy: 'action', label, origin: 'Fighter' }) as DerivedSheet['actions'][number];

  it('says whether the card has a line, an action chip left out as the card leaves it', () => {
    const features = [feature('Extra Attack')];
    expect(hasCombatOptions({ features, actions: [] })).toBe(true);
    expect(hasCombatOptions({ features, actions: [action('Extra Attack (2)')] })).toBe(false);
    expect(hasCombatOptions({ features: [], actions: [] })).toBe(false);
  });
});
