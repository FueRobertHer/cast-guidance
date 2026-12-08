// @vitest-environment jsdom
// The jump strip (DS PlaySection; Play tab round 2, PR 18b): a pill for each
// part of Play that is drawn, in the order the parts are drawn, read from the
// page. A tap scrolls the part into view and moves focus to it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayQuickJump } from './PlayQuickJump';

afterEach(cleanup);

const pills = () =>
  within(screen.getByRole('navigation', { name: 'Jump to section' }))
    .getAllByRole('link')
    .map((a) => a.textContent);

/** A card that draws itself later, on its own, without the tab drawing again. */
let showLate: (on: boolean) => void = () => {};
function Late() {
  const [on, setOn] = useState(false);
  showLate = setOn;
  return on ? <section id="play-actions">Actions</section> : null;
}

/** A tab as PlayTab draws one on a phone: the strip, the HP card, the second column, the rests. */
function Tab({ withAttacks = true }: { withAttacks?: boolean }) {
  return (
    <div data-play-tab="">
      <PlayQuickJump />
      <section id="play-vitals">HP</section>
      <div data-play-other="">
        {withAttacks && <section id="play-attacks">Attacks</section>}
        <Late />
        <section id="play-spellcasting">Cleric spellcasting</section>
        {/* Not a part: no pill. */}
        <section id="play-elsewhere">Elsewhere</section>
      </div>
      <section id="play-rests">Rests</section>
    </div>
  );
}

/** The second column's cards in the order its own state says, as reorder mode moves them. */
let setLateOrder: (ids: string[]) => void = () => {};
function Ordered({ initial }: { initial: string[] }) {
  const [ids, setIds] = useState(initial);
  setLateOrder = setIds;
  return ids.map((id) => (
    <section key={id} id={`play-${id}`}>
      {id}
    </section>
  ));
}

/** A tab whose second column's cards are keyed and drawn in `order`. */
function OrderedTab({ order }: { order: string[] }) {
  return (
    <div data-play-tab="">
      <PlayQuickJump />
      <section id="play-vitals">HP</section>
      <div data-play-other="">
        {order.map((id) => (
          <section key={id} id={`play-${id}`}>
            {id}
          </section>
        ))}
      </div>
      <section id="play-rests">Rests</section>
    </div>
  );
}

describe('the jump strip', () => {
  it('has a pill for each part drawn, in the order they are drawn', () => {
    render(<Tab />);
    expect(pills()).toEqual(['HP', 'Attacks', 'Spells', 'Rests']);
    const spells = screen.getByRole('link', { name: 'Spells' });
    expect(spells.getAttribute('href')).toBe('#play-spellcasting');
  });

  it('drops the pill of a part the tab stops drawing', () => {
    const { rerender } = render(<Tab />);
    rerender(<Tab withAttacks={false} />);
    expect(pills()).toEqual(['HP', 'Spells', 'Rests']);
  });

  it('gains a pill when a card draws itself after the tab did', async () => {
    render(<Tab />);
    act(() => showLate(true));
    await waitFor(() => expect(pills()).toEqual(['HP', 'Attacks', 'Actions', 'Spells', 'Rests']));
    act(() => showLate(false));
    await waitFor(() => expect(pills()).toEqual(['HP', 'Attacks', 'Spells', 'Rests']));
  });

  // Plan PR 17: a card moved in reorder mode moves its section, keyed, so its
  // pill moves with it, whether the tab draws again or the column alone does.
  it('follows the cards into a moved order', async () => {
    const { rerender } = render(<OrderedTab order={['attacks', 'spellcasting', 'actions']} />);
    expect(pills()).toEqual(['HP', 'Attacks', 'Spells', 'Actions', 'Rests']);
    rerender(<OrderedTab order={['spellcasting', 'attacks', 'actions']} />);
    expect(pills()).toEqual(['HP', 'Spells', 'Attacks', 'Actions', 'Rests']);
    cleanup();

    render(
      <div data-play-tab="">
        <PlayQuickJump />
        <div data-play-other="">
          <Ordered initial={['resources', 'attacks', 'combat-options']} />
        </div>
      </div>,
    );
    expect(pills()).toEqual(['Resources', 'Attacks', 'Keep in mind']);
    act(() => setLateOrder(['combat-options', 'resources', 'attacks']));
    await waitFor(() => expect(pills()).toEqual(['Keep in mind', 'Resources', 'Attacks']));
  });

  describe('a tap', () => {
    // jsdom lays nothing out and has no scrollIntoView.
    const scroll = vi.fn();
    beforeEach(() => {
      scroll.mockClear();
      Element.prototype.scrollIntoView = scroll;
    });

    it('scrolls the part to the top and moves focus to it', () => {
      render(<Tab />);
      fireEvent.click(screen.getByRole('link', { name: 'Spells' }));
      const section = document.getElementById('play-spellcasting') as HTMLElement;
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(section);
      // No matchMedia in jsdom: no reduced motion asked for.
      expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
      expect(document.activeElement).toBe(section);
      // Focusable only while it holds focus, as a skip link's target is.
      expect(section.getAttribute('tabindex')).toBe('-1');
      act(() => section.blur());
      expect(section.hasAttribute('tabindex')).toBe(false);
    });

    it('scrolls at once when the device asks for reduced motion', () => {
      const matchMedia = window.matchMedia;
      window.matchMedia = ((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })) as unknown as typeof window.matchMedia;
      try {
        render(<Tab />);
        fireEvent.click(screen.getByRole('link', { name: 'Rests' }));
        expect(scroll).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
      } finally {
        window.matchMedia = matchMedia;
      }
    });

    it('leaves a click meant for a new tab to the browser', () => {
      render(<Tab />);
      fireEvent.click(screen.getByRole('link', { name: 'Spells' }), { ctrlKey: true });
      expect(scroll).not.toHaveBeenCalled();
    });
  });
});
