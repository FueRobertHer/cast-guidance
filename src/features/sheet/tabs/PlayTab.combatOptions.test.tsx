// @vitest-environment jsdom
// Play's Keep in mind card through the real sheet (plan PR 11b): a fighter who
// has every step of Extra Attack and both of the Champion's crit features
// sees one line for each, at the step reached.
import 'fake-indexeddb/auto';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataEntity } from '@/engine/types';
import {
  classEntry,
  HARNESS_TIMEOUT,
  renderSheet,
  resetSheetHarness,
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

/** Feats that carry a later step's name, as a class's cards would. */
const LATER = [
  'Two Extra Attacks',
  'Three Extra Attacks',
  'Improved Critical',
  'Superior Critical',
];
const feat = (name: string): DataEntity => ({ name, source: 'TST', entries: [`${name}.`] });

/** The Keep in mind card's lines, as their buttons read. */
function combatLines(): string[] {
  const fold = screen.getByRole('button', { name: 'Keep in mind', expanded: true });
  const body = document.getElementById(fold.getAttribute('aria-controls') ?? '');
  return within(body as HTMLElement)
    .getAllByRole('button')
    .map((b) => b.textContent ?? '');
}

describe('Keep in mind', () => {
  it('shows Extra Attack once, at its last step, and the crit range the attacks use', async () => {
    // A Warrior 5 (Extra Attack) with every later step.
    const doc = testCharacter('Ser Brand', [classEntry('Warrior', 5)], { str: 16 });
    doc.feats = LATER.map((name, i) => ({ ref: { name, source: 'TST' }, instanceId: `f${i}` }));
    await renderSheet(doc, { extra: { feat: LATER.map(feat) } });

    expect(combatLines()).toEqual([
      'Three Extra AttacksAttack four times whenever you take the Attack action.',
      'Superior CriticalA roll of 18, 19, or 20 is now a critical hit with your weapons.',
    ]);
  });

  it('says how many attacks a lone Extra Attack gives', async () => {
    await renderSheet(testCharacter('Ser Plain', [classEntry('Warrior', 5)], { str: 16 }));
    expect(combatLines()).toEqual([
      'Extra AttackAttack twice whenever you take the Attack action.',
    ]);
  });

  // Titled and captioned as features to remember, promising neither actions
  // (the round 2 UX review) nor "no action" (Martial Arts and War Magic cost a
  // bonus action); folded, it counts features, as its lines are.
  it('reads as features to remember, and counts them when folded', async () => {
    await renderSheet(testCharacter('Ser Plain', [classEntry('Warrior', 5)], { str: 16 }));
    expect(screen.getByText('Features to remember as they come up.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep in mind', expanded: true }));
    expect(
      screen.getByRole('button', { name: 'Keep in mind 1 feature', expanded: false }),
    ).toBeTruthy();
  });
});
