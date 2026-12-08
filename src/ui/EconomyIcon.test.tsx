// @vitest-environment jsdom
// DS-001 Iconography: the turn-economy marks. A flat-top hexagon, a triangle,
// a diamond and two chevrons, filled or hollow (plan PR 15), named for their
// economy on a row.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ActionEconomy } from '@/engine/types';
import { EconomyIcon, EconomyMark } from './EconomyIcon';
import { FilterToggles } from './FilterToggles';

afterEach(cleanup);

/** What a mark drew: its economy, whether its shape is filled, and its paths. */
function drawn(container: HTMLElement) {
  const svg = container.querySelector('svg');
  if (svg === null) throw new Error('no mark drawn');
  const paths = [...svg.querySelectorAll('path')];
  return {
    economy: svg.dataset.economy,
    filled: paths.some((p) => p.getAttribute('fill') === 'currentColor'),
    paths,
    svg,
  };
}

const ALL: ActionEconomy[] = ['action', 'bonus', 'reaction', 'none'];

describe('EconomyIcon', () => {
  it("draws each economy's own shape, and says which it drew", () => {
    // Written out, so two shapes swapped fail here, not only in a screenshot.
    const SHAPE: Record<ActionEconomy, string> = {
      action: 'M2.5 12 7.25 3.77h9.5L21.5 12l-4.75 8.23h-9.5Z',
      bonus: 'M13.73 4a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z',
      reaction:
        'M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41L13.7 2.71a2.41 2.41 0 0 0-3.41 0Z',
      none: 'm6 17 5-5-5-5m7 10 5-5-5-5',
    };
    for (const economy of ALL) {
      const { economy: said, paths } = drawn(render(<EconomyIcon economy={economy} />).container);
      expect(said).toBe(economy);
      expect(paths.map((p) => p.getAttribute('d'))).toEqual([SHAPE[economy]]);
      cleanup();
    }
  });

  it('is hollow unless filled, and the chevrons are never filled', () => {
    for (const economy of ALL) {
      expect(drawn(render(<EconomyIcon economy={economy} />).container).filled).toBe(false);
      cleanup();
      expect(drawn(render(<EconomyIcon economy={economy} filled />).container).filled).toBe(
        economy !== 'none',
      );
      cleanup();
    }
  });

  it("draws the action's hexagon flat-top with sharp corners, never turned", () => {
    const { paths, svg } = drawn(render(<EconomyIcon economy="action" />).container);
    // Its side corners on the middle line, its top and foot level.
    expect(paths[0]?.getAttribute('d')).toBe('M2.5 12 7.25 3.77h9.5L21.5 12l-4.75 8.23h-9.5Z');
    expect(paths[0]?.getAttribute('stroke-linejoin')).toBe('miter');
    expect(svg.getAttribute('class')).not.toContain('rotate');
  });

  it('takes the theme stroke through its class, with Lucide’s 2 until the theme loads', () => {
    const { svg } = drawn(render(<EconomyIcon economy="bonus" />).container);
    expect(svg.getAttribute('class')?.split(' ')).toContain('economy-icon');
    expect(svg.getAttribute('stroke-width')).toBe('2');
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
  });

  it("marks an effect's extra slot with a plus: a hole in the filled mark, strokes in the hollow one", () => {
    const filled = drawn(render(<EconomyIcon economy="action" filled extra />).container);
    // The outline keeps the stroke and nothing else; the fill, stroked by
    // nothing, carries the plus as an even-odd hole.
    expect(filled.paths).toHaveLength(2);
    expect(filled.paths[0]?.getAttribute('fill')).toBe('none');
    expect(filled.paths[1]?.getAttribute('fill')).toBe('currentColor');
    expect(filled.paths[1]?.getAttribute('fill-rule')).toBe('evenodd');
    expect(filled.paths[1]?.getAttribute('stroke')).toBe('none');
    // The hole: the shape, then a closed plus 7 units across inside it.
    const hexagon = filled.paths[0]?.getAttribute('d') ?? '';
    expect(filled.paths[1]?.getAttribute('d')).toBe(
      `${hexagon}M11 8.5h2v2.5h2.5v2h-2.5v2.5h-2v-2.5h-2.5v-2h2.5Z`,
    );
    cleanup();
    const hollow = drawn(render(<EconomyIcon economy="action" extra />).container);
    expect(hollow.filled).toBe(false);
    expect(hollow.paths).toHaveLength(2);
    expect(hollow.paths[1]?.getAttribute('d')).toBe('M12 8.5v7M8.5 12h7');
    cleanup();
  });

  it("sits the triangle's plus low, clear of its base and its sides", () => {
    // Centred at 14, not the box's 12: the triangle is wider low down. At
    // 14.5 the hollow plus all but met the base at High Contrast's stroke.
    const filled = drawn(render(<EconomyIcon economy="bonus" filled extra />).container);
    expect(filled.paths[1]?.getAttribute('d')).toMatch(
      /M11 10\.5h2v2\.5h2\.5v2h-2\.5v2\.5h-2v-2\.5h-2\.5v-2h2\.5Z$/,
    );
    cleanup();
    const hollow = drawn(render(<EconomyIcon economy="bonus" extra />).container);
    expect(hollow.paths[1]?.getAttribute('d')).toBe('M12 10.5v7M8.5 14h7');
  });

  it('is hidden from assistive tech and adds no text', () => {
    const { container } = render(<EconomyIcon economy="bonus" />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('title')).toBeNull();
    expect(container.textContent).toBe('');
  });
});

describe('EconomyMark', () => {
  it('is filled and ink-muted unless told otherwise, its colour replaced, not added to', () => {
    render(
      <>
        <EconomyMark economy="action" />
        <EconomyMark economy="bonus" filled={false} className="text-ink" />
      </>,
    );
    const action = screen.getByRole('img', { name: 'Action' });
    expect(drawn(action).filled).toBe(true);
    expect(action.className.split(' ')).toContain('text-ink-muted');
    const bonus = screen.getByRole('img', { name: 'Bonus action' });
    expect(drawn(bonus).filled).toBe(false);
    expect(bonus.className.split(' ')).toContain('text-ink');
    expect(bonus.className).not.toContain('text-ink-muted');
  });

  it('is named for its economy, to assistive tech and in its tooltip', () => {
    render(
      <>
        <EconomyMark economy="action" />
        <EconomyMark economy="bonus" />
        <EconomyMark economy="reaction" />
        <EconomyMark economy="none" />
      </>,
    );
    expect(screen.getByRole('img', { name: 'Action' }).title).toBe('Action');
    expect(screen.getByRole('img', { name: 'Bonus action' }).title).toBe('Bonus action');
    expect(screen.getByRole('img', { name: 'Reaction' }).title).toBe('Reaction');
    expect(screen.getByRole('img', { name: 'Free' }).title).toBe('Free: takes no action');
  });
});

describe('FilterToggles (DS-001 FilterChips)', () => {
  function Harness() {
    const [on, setOn] = useState<string[]>([]);
    return (
      <>
        <FilterToggles
          label="Casting time"
          options={[
            { value: 'action', label: 'Action' },
            { value: 'bonus', label: 'Bonus', icon: <EconomyIcon economy="bonus" /> },
          ]}
          value={on}
          onChange={setOn}
        />
        <output>{on.join(',')}</output>
      </>
    );
  }

  it('is a named group of toggles, any number on, each its own way back off', () => {
    render(<Harness />);
    const group = screen.getByRole('group', { name: 'Casting time' });
    const action = screen.getByRole('button', { name: 'Action', pressed: false });
    const bonus = screen.getByRole('button', { name: 'Bonus', pressed: false });
    expect(group.contains(action) && group.contains(bonus)).toBe(true);
    fireEvent.click(bonus);
    fireEvent.click(action);
    expect(screen.getByRole('status').textContent).toBe('bonus,action');
    expect(screen.getByRole('button', { name: 'Bonus', pressed: true })).toBeTruthy();
    fireEvent.click(bonus);
    expect(screen.getByRole('status').textContent).toBe('action');
  });

  it('sizes each chip for a thumb (A11Y-002)', () => {
    render(<Harness />);
    for (const chip of screen.getAllByRole('button')) {
      expect(chip.className.split(' ')).toContain('min-h-tap');
    }
  });
});
