// @vitest-environment jsdom
// The numbers Review shows before Create: the ones the sheet will show, marks
// included, for builds where a check is more than its modifier.
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type CharacterDoc, type EffectInput, newCharacterDoc } from '@/engine/types';
import { spokenText } from '../../../tests-fixtures/a11y';
import { makeTestContext } from '../../../tests-fixtures/testWorld';
import { ReviewStats } from './ReviewStats';

afterEach(cleanup);

/** A level-3 Warrior (proficiency +2) with STR 14 and DEX 12, changed by `build`. */
function renderReview(build: (doc: CharacterDoc) => void = () => undefined) {
  const doc = newCharacterDoc('hero-1', 'Aria', 't');
  doc.abilities.method = 'manual';
  doc.abilities.base = { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 3, hp: ['avg', 'avg', 'avg'] }];
  doc.choices = { 'class:warrior|tst:skill:0': ['Athletics', 'Intimidation'] };
  build(doc);
  render(<ReviewStats sheet={deriveSheet(doc, makeTestContext())} />);
}

const items = (name: string) =>
  within(screen.getByRole('region', { name })).getAllByRole('listitem').map(spokenText);
const skill = (name: string) => items('Skills').find((s) => s.includes(` ${name} (`));

const origin = { label: 'Test', uid: 'test|tst', type: 'class' } as const;

describe('Review stats', () => {
  it('reads each ability as its bonus over its score, and each skill with its mark', () => {
    renderReview();
    expect(items('Abilities')[0]).toBe('Strength +2 score 14');
    expect(skill('Athletics')).toBe('proficient Athletics (Strength) +4');
    expect(skill('History')).toBe('not proficient History (Intelligence) +0');
  });

  it('shows half proficiency in the checks and marks it, as the sheet does', () => {
    const jack: EffectInput = { origin, kind: 'halfProf', round: 'down' };
    renderReview((d) => void (d.customEffects = [jack]));
    // The plain STR check is +2 and half of +2: the tile says +3, not the modifier.
    expect(items('Abilities')[0]).toBe('half proficient Strength +3 score 14');
    expect(skill('History')).toBe('half proficient History (Intelligence) +1');
    expect(skill('Athletics')).toBe('proficient Athletics (Strength) +4');
  });

  it('marks expertise, with twice the proficiency bonus', () => {
    const stealth: EffectInput = { origin, kind: 'skillProf', skill: 'Stealth', level: 2 };
    renderReview((d) => void (d.customEffects = [stealth]));
    expect(skill('Stealth')).toBe('expertise Stealth (Dexterity) +5');
  });

  it('says when a score was set by hand', () => {
    renderReview((d) => void (d.overrides['ability.str'] = { value: 18 }));
    expect(items('Abilities')[0]).toBe('Strength +4 score 18 (set manually)');
  });
});
