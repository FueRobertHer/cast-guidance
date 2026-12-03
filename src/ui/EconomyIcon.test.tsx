// @vitest-environment jsdom
// DS-001 Iconography: the turn-economy marks. A flat-top Hexagon, Triangle,
// Diamond and ChevronsRight, named for their economy on a row.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EconomyIcon, EconomyMark } from './EconomyIcon';
import { FilterToggles } from './FilterToggles';

afterEach(cleanup);

/** The Lucide icon a render drew, by its class, or null for none. */
function drawn(container: HTMLElement): string | null {
  const svg = container.querySelector('svg');
  if (svg === null) return null;
  return [...svg.classList].find((c) => c.startsWith('lucide-')) ?? 'unknown';
}

describe('EconomyIcon', () => {
  it('draws Hexagon, Triangle, Diamond and ChevronsRight', () => {
    expect(drawn(render(<EconomyIcon economy="action" />).container)).toBe('lucide-hexagon');
    cleanup();
    expect(drawn(render(<EconomyIcon economy="bonus" />).container)).toBe('lucide-triangle');
    cleanup();
    expect(drawn(render(<EconomyIcon economy="reaction" />).container)).toBe('lucide-diamond');
    cleanup();
    expect(drawn(render(<EconomyIcon economy="none" />).container)).toBe('lucide-chevrons-right');
  });

  it("turns the action's Hexagon flat-top, so it is never the d20's outline", () => {
    const turned = (economy: 'action' | 'bonus' | 'reaction' | 'none') => {
      const svg = render(<EconomyIcon economy={economy} />).container.querySelector('svg');
      cleanup();
      return svg?.classList.contains('rotate-90');
    };
    expect(turned('action')).toBe(true);
    expect(turned('bonus')).toBe(false);
    expect(turned('reaction')).toBe(false);
    expect(turned('none')).toBe(false);
  });

  it('is hidden from assistive tech and adds no text', () => {
    const { container } = render(<EconomyIcon economy="bonus" />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).toBe('');
  });
});

describe('EconomyMark', () => {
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
