// @vitest-environment jsdom
// A pool's control on Play (`PoolControl`): a pip per use up to 12, in the
// box its surface gives them, and past 12 the stepper Resources has always
// drawn, so a granted spell's own pool of 13 uses or more reads as one too.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deriveSheet } from '@/engine/derive';
import { type DataEntity, type EngineContext, newCharacterDoc } from '@/engine/types';
import { renderWithPlay } from '../../../../../tests-fixtures/playModel';
import { makeTestContext } from '../../../../../tests-fixtures/testWorld';
import { GrantedSpellsCard } from './GrantedSpellsCard';
import { PoolControl } from './PoolControl';

afterEach(cleanup);

describe('a pool of up to 12 uses', () => {
  it('is a pip per use in its surface’s box, each spending or giving back', () => {
    const onSet = vi.fn();
    render(
      <PoolControl
        label="Ki"
        max={4}
        used={1}
        onSet={onSet}
        tone="ink"
        frame={(pips) => <div data-testid="box">{pips} 3 of 4</div>}
      />,
    );
    const box = screen.getByTestId('box');
    expect(within(box).getAllByRole('button', { name: /^Ki use \d$/ })).toHaveLength(4);
    expect(box.textContent).toContain('3 of 4');
    fireEvent.click(screen.getByRole('button', { name: 'Ki use 2' }));
    expect(onSet).toHaveBeenLastCalledWith(2);
    fireEvent.click(screen.getByRole('button', { name: 'Ki use 1' }));
    expect(onSet).toHaveBeenLastCalledWith(0);
  });
});

describe('a pool of more than 12 uses', () => {
  it('is a stepper by fives and ones, held inside the pool', () => {
    const onSet = vi.fn();
    const frame = vi.fn();
    render(<PoolControl label="Ki" max={14} used={12} onSet={onSet} tone="ink" frame={frame} />);
    expect(frame).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /use 1$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Spend 5 Ki' }));
    expect(onSet).toHaveBeenLastCalledWith(14);
    fireEvent.click(screen.getByRole('button', { name: 'Restore 5 Ki' }));
    expect(onSet).toHaveBeenLastCalledWith(7);
    fireEvent.click(screen.getByRole('button', { name: 'Restore 1 Ki' }));
    expect(onSet).toHaveBeenLastCalledWith(11);
    expect(screen.getByRole('button', { name: /2 \/ 14 Ki left/ })).toBeTruthy();
  });

  it('cannot spend past empty or give back past full', () => {
    const { rerender } = render(
      <PoolControl
        label="Ki"
        max={14}
        used={14}
        onSet={() => undefined}
        tone="ink"
        frame={() => null}
      />,
    );
    expect(screen.getByRole('button', { name: 'Spend 1 Ki' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Restore 1 Ki' }).hasAttribute('disabled')).toBe(
      false,
    );
    rerender(
      <PoolControl
        label="Ki"
        max={14}
        used={0}
        onSet={() => undefined}
        tone="ink"
        frame={() => null}
      />,
    );
    expect(screen.getByRole('button', { name: 'Spend 1 Ki' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Restore 1 Ki' }).hasAttribute('disabled')).toBe(
      true,
    );
  });
});

/** A feat with a spell of its own, cast 15 times a day: one row holds the pool. */
const deepWell: DataEntity = {
  name: 'Deep Well',
  source: 'TST',
  additionalSpells: [{ ability: 'cha', innate: { _: { daily: { '15': ['daze mote|tst'] } } } }],
  entries: ['A deep well of motes.'],
};

function world(): EngineContext {
  const base = makeTestContext();
  return {
    get: (type, name, source) =>
      type === 'feat' && name.toLowerCase() === 'deep well'
        ? deepWell
        : base.get(type, name, source),
    byType: (type) => [...base.byType(type), ...(type === 'feat' ? [deepWell] : [])],
  };
}

describe('a granted spell’s own pool', () => {
  it('turns into the stepper past 12 uses, as a pool in Resources does, on a line of its own', () => {
    const doc = newCharacterDoc('w1', 'Well', 't');
    doc.feats = [{ ref: { name: 'Deep Well', source: 'TST' }, instanceId: 'f1' }];
    const ctx = world();
    const sheet = deriveSheet(doc, ctx);
    const pool = sheet.resources.find((r) => r.max === 15);
    if (pool === undefined) throw new Error('no 15-use pool');
    const update = vi.fn();
    renderWithPlay(<GrantedSpellsCard />, { doc, sheet, entities: ctx, update });
    const row = screen
      .getByRole('button', { name: /^daze mote$/i })
      .closest<HTMLElement>('[data-grant-row]');
    if (row === null) throw new Error('no granted row for Daze Mote');
    expect(within(row).queryByRole('button', { name: /use 1$/ })).toBeNull();
    const spend = within(row).getByRole('button', { name: `Spend 5 ${pool.label}` });
    // Not in the line under the name, where its pips would be: the row's width
    // is what its five controls need on a phone.
    const under = within(row).getByText(/^Deep Well/).parentElement;
    expect(under?.contains(spend)).toBe(false);
    fireEvent.click(spend);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
