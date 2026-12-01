// @vitest-environment jsdom
// The roll toast loads after the app's shell (out of the entry chunk). A roll
// made while its code is still on the way must still show once it lands, as
// it did when the toast was in the entry chunk; one made before the shell
// mounted stays unshown, as before.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RollResult } from '@/dice/types';
import { rollLogStore } from '@/stores/rollLog';
import { LazyRollToast } from './LazyRollToast';

/** Holds the toast's module back until `land` is called. */
const gate = vi.hoisted(() => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, land: () => open() };
});

vi.mock('./RollToast', async (importOriginal) => {
  await gate.opened;
  return importOriginal();
});

function check(id: string, label: string, total: number): RollResult {
  return {
    id,
    expr: '1d20+3',
    label,
    kind: 'd20',
    total,
    at: 0,
    terms: [
      { kind: 'dice', sign: 1, sides: 20, rolls: [{ v: total - 3, kept: true }] },
      { kind: 'mod', value: 3 },
    ],
    meta: { d20: { natural: total - 3 } },
  };
}

afterEach(() => {
  cleanup();
  rollLogStore.setState({ rolls: [], seq: 0 });
});

describe('LazyRollToast', () => {
  it('shows a roll made while the toast was loading, and not one made before the shell', async () => {
    act(() => rollLogStore.getState().append(check('r0', 'Old Perception check', 11)));
    render(<LazyRollToast />);
    act(() => rollLogStore.getState().append(check('r1', 'Stealth check', 17)));
    expect(screen.queryByText('Stealth check')).toBeNull();

    await act(async () => gate.land());

    // The toast's module graph is large: its first import is slow in a test.
    expect(await screen.findByText('Stealth check', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText('Old Perception check')).toBeNull();
  });
});
