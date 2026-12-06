// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyPlayState, type PlayState, type SpellcastingBlock } from '@/engine/types';
import { SpellSlots } from './SpellSlots';

afterEach(cleanup);

const value = { value: 15, base: 15, overridden: false, parts: [] };

function block(over: Partial<SpellcastingBlock>): SpellcastingBlock {
  return {
    classUid: 'c1',
    className: 'Wizard',
    ability: 'int',
    mode: 'spellbook',
    saveDc: value,
    attackMod: value,
    slots: [],
    ...over,
  } as SpellcastingBlock;
}

/** SpellSlots over a play state of its own, drawn again after each change. */
function Harness({
  b,
  play,
  framed,
  shared,
  onPlay,
}: {
  b: SpellcastingBlock;
  play: PlayState;
  framed: boolean;
  shared: boolean;
  onPlay: (play: PlayState) => void;
}) {
  const [state, setState] = useState(play);
  return (
    <SpellSlots
      block={b}
      play={state}
      update={(fn) => {
        const doc = { play: structuredClone(state) };
        fn(doc as never);
        setState(doc.play);
        onPlay(doc.play);
      }}
      showSlots
      shared={shared}
      framed={framed}
    />
  );
}

function draw(
  b: SpellcastingBlock,
  { framed = false, shared = false, play = emptyPlayState() } = {},
) {
  let state: PlayState = play;
  const view = render(
    <Harness
      b={b}
      play={play}
      framed={framed}
      shared={shared}
      onPlay={(next) => {
        state = next;
      }}
    />,
  );
  return { view, played: () => state };
}

/** The grid cell a pip sits in, the element whose class says its width. */
const cellOf = (pipName: string) =>
  screen.getByRole('button', { name: pipName }).parentElement?.parentElement;

describe('SpellSlots on Play, the compact grid', () => {
  it('says each level as an ordinal over its count, beside its pips', () => {
    draw(block({ slots: [4, 3, 2] }), {
      play: { ...emptyPlayState(), slotsSpent: [1, 0, 2] },
    });
    expect(screen.getByText('1st')).toBeTruthy();
    expect(screen.getByText('3 of 4')).toBeTruthy();
    expect(screen.getByText('2nd')).toBeTruthy();
    expect(screen.getByText('3 of 3')).toBeTruthy();
    expect(screen.getByText('3rd')).toBeTruthy();
    expect(screen.getByText('0 of 2')).toBeTruthy();
    expect(screen.queryByText('Level 1')).toBeNull();
  });

  it('gives a level a full row by its count of pips, not by which level it is', () => {
    // A homebrew table: three at 1st fits a cell; four at 2nd and five at 3rd do not.
    draw(block({ slots: [3, 4, 5, 1] }));
    expect(cellOf('Level 1 slot 1')?.className).not.toContain('col-span-full');
    expect(cellOf('Level 2 slot 1')?.className).toContain('col-span-full');
    expect(cellOf('Level 3 slot 1')?.className).toContain('col-span-full');
    expect(cellOf('Level 4 slot 1')?.className).not.toContain('col-span-full');
  });

  it('keeps pact slots and the arcana in full rows, and the caption when slots are shared', () => {
    draw(
      block({
        className: 'Warlock',
        mode: 'known',
        slots: [2],
        pactSlots: { count: 3, level: 5 },
        mysticArcanum: [6, 7],
      }),
      { shared: true, play: { ...emptyPlayState(), pactSlotsSpent: 1, arcanumUsed: [7] } },
    );
    expect(screen.getByText('Pact (level 5)')).toBeTruthy();
    expect(screen.getByText('2 of 3')).toBeTruthy();
    expect(cellOf('Pact slot 1')?.className).toContain('col-span-full');
    expect(screen.getByText('Mystic Arcanum')).toBeTruthy();
    expect(screen.getByText('6th')).toBeTruthy();
    expect(screen.getByText('7th')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Level 7 arcanum' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByText('Slots (shared across classes)').className).toContain('col-span-full');
  });

  it('spends and regains a slot by tapping its pips', () => {
    const { played } = draw(block({ slots: [0, 3] }));
    const pip = () => screen.getByRole('button', { name: 'Level 2 slot 2' });
    fireEvent.click(pip());
    expect(played().slotsSpent[1]).toBe(2);
    expect(screen.getByText('1 of 3')).toBeTruthy();
    expect(pip().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(pip());
    expect(played().slotsSpent[1]).toBe(1);
    expect(screen.getByText('2 of 3')).toBeTruthy();
  });

  it('draws nothing for a class with no slots of its own to show', () => {
    const { view } = draw(block({ slots: [0, 0] }));
    expect(view.container.innerHTML).toBe('');
  });
});

describe('SpellSlots on the Spells tab, framed', () => {
  it('keeps one row per level, named in words, with its count at the end', () => {
    draw(block({ slots: [4, 3] }), { framed: true, shared: true });
    expect(screen.getByText('Level 1')).toBeTruthy();
    expect(screen.getByText('4 of 4')).toBeTruthy();
    expect(screen.getByText('Level 2')).toBeTruthy();
    expect(screen.getByText('Slots (shared across classes)')).toBeTruthy();
    expect(screen.queryByText('1st')).toBeNull();
  });
});
