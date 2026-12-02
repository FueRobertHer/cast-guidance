// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterDoc } from '@/engine/types';
import { namelessControls } from '../../../tests-fixtures/a11y';
import { AbilitiesStep, type ShownMethod } from './AbilitiesStep';
import type { Scores } from './abilityMethods';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ALL_10: Scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

/** Mock `Math.random` to yield specific d6 faces (1..6) in order. */
function mockDiceFaces(faces: readonly number[]) {
  let i = 0;
  return vi.spyOn(Math, 'random').mockImplementation(() => {
    const face = faces[i % faces.length] ?? 1;
    i += 1;
    return (face - 1) / 6 + 0.01;
  });
}

function Harness({
  initialMethod = 'standard',
  initialBase = ALL_10,
  className = 'Monk',
  onReplaceSpy,
}: {
  initialMethod?: ShownMethod;
  initialBase?: Scores;
  className?: string;
  onReplaceSpy?: (base: Scores, title: string) => void;
}) {
  const [abilities, setAbilities] = useState<CharacterDoc['abilities']>({
    method: initialMethod,
    base: initialBase,
  });
  return (
    <AbilitiesStep
      abilities={abilities}
      className={className}
      onMethod={(method) => setAbilities((a) => ({ ...a, method }))}
      onScores={(base) => setAbilities((a) => ({ ...a, base }))}
      onReplace={(base, title) => {
        onReplaceSpy?.(base, title);
        setAbilities((a) => ({ ...a, base }));
      }}
    />
  );
}

describe('AbilitiesStep roll mode (4d6 drop lowest)', () => {
  // Totals: 15, 14, 14, 12, 10, 9 (includes duplicate 14s to exercise swap handling)
  const ROLL_FACES = [
    6,
    5,
    4,
    2, // 15 (drop 2)
    5,
    5,
    4,
    1, // 14 (drop 1)
    6,
    4,
    4,
    2, // 14 (drop 2)
    5,
    4,
    3,
    2, // 12 (drop 2)
    4,
    3,
    3,
    1, // 10 (drop 1)
    4,
    3,
    2,
    1, // 9  (drop 1)
  ];

  it('offers Roll as a 4th method alongside Standard array, Point buy, and Manual', () => {
    render(<Harness />);
    const group = screen.getByRole('group', { name: 'Score method' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Standard array', 'Point buy', 'Roll', 'Manual']);
    fireEvent.click(within(group).getByRole('button', { name: 'Roll' }));
    expect(screen.getByRole('button', { name: 'Roll', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Roll 4d6 (drop lowest)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Increase STR' })).toBeNull();
    expect(namelessControls()).toEqual([]);
  });

  it('rolls 4d6-drop-lowest, displays dropped dice struck through, and auto-assigns for the class', () => {
    mockDiceFaces(ROLL_FACES);
    const onReplace = vi.fn();
    render(<Harness initialMethod="roll" className="Monk" onReplaceSpy={onReplace} />);

    fireEvent.click(screen.getByRole('button', { name: 'Roll 4d6 (drop lowest)' }));

    // Button updates to Roll again once a set is rolled.
    expect(screen.getByRole('button', { name: 'Roll again' })).toBeTruthy();
    expect(namelessControls()).toEqual([]);

    // All 6 rolls are listed with dropped dice in <del> elements and bold kept totals.
    const list = screen.getByRole('list', { name: 'Rolled ability scores' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(6);
    expect(items[0]?.querySelector('del')?.textContent).toContain('2');
    expect(items[0]?.textContent).toContain('6, 5, 4, dropped 2= 15');
    expect(items[5]?.querySelector('del')?.textContent).toContain('1');
    expect(items[5]?.textContent).toContain('4, 3, 2, dropped 1= 9');

    // Auto-assigned to Monk priority: DEX 15, WIS 14, CON 14, STR 12, CHA 10, INT 9.
    expect(onReplace).toHaveBeenCalledWith(
      { str: 12, dex: 15, con: 14, int: 9, wis: 14, cha: 10 },
      'Rolled 4d6 (drop lowest)',
    );
    expect((screen.getByLabelText('Dexterity (DEX)') as HTMLSelectElement).value).toBe('15');
    expect((screen.getByLabelText('Wisdom (WIS)') as HTMLSelectElement).value).toBe('14');
    expect((screen.getByLabelText('Constitution (CON)') as HTMLSelectElement).value).toBe('14');
    expect((screen.getByLabelText('Strength (STR)') as HTMLSelectElement).value).toBe('12');
    expect((screen.getByLabelText('Charisma (CHA)') as HTMLSelectElement).value).toBe('10');
    expect((screen.getByLabelText('Intelligence (INT)') as HTMLSelectElement).value).toBe('9');
  });

  it('swaps scores cleanly even with duplicate totals and re-assigns for class on demand', () => {
    mockDiceFaces(ROLL_FACES);
    render(<Harness initialMethod="roll" className="Monk" />);
    fireEvent.click(screen.getByRole('button', { name: 'Roll 4d6 (drop lowest)' }));

    // WIS and CON both hold 14: WIS's own "14" option must NOT say "(swap with CON)".
    const wis = screen.getByLabelText('Wisdom (WIS)') as HTMLSelectElement;
    expect(within(wis).getByRole('option', { name: '14' })).toBeTruthy();
    expect(within(wis).getByRole('option', { name: '15 (swap with DEX)' })).toBeTruthy();

    // Swap STR (12) onto 15 -> STR becomes 15, DEX becomes 12.
    const str = screen.getByLabelText('Strength (STR)') as HTMLSelectElement;
    fireEvent.change(str, { target: { value: '15' } });
    expect(str.value).toBe('15');
    expect((screen.getByLabelText('Dexterity (DEX)') as HTMLSelectElement).value).toBe('12');

    // One-tap Assign for a Monk restores DEX 15, WIS 14, CON 14, STR 12, CHA 10, INT 9.
    fireEvent.click(screen.getByRole('button', { name: 'Assign for a Monk' }));
    expect((screen.getByLabelText('Dexterity (DEX)') as HTMLSelectElement).value).toBe('15');
    expect((screen.getByLabelText('Strength (STR)') as HTMLSelectElement).value).toBe('12');
  });
});
