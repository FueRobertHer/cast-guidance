// @vitest-environment jsdom
// The ritual mark (Play D3): named for assistive tech, "Ritual only" where a spell
// casts only as a ritual, and gradients that never collide between two marks.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RitualMark } from './RitualIcon';

afterEach(cleanup);

describe('RitualMark', () => {
  it('is named Ritual, or Ritual only with the words after it', () => {
    render(
      <>
        <RitualMark />
        <RitualMark only />
      </>,
    );
    expect(screen.getByRole('img', { name: 'Ritual' }).textContent).toBe('');
    expect(screen.getByRole('img', { name: 'Ritual only' }).textContent).toBe('Ritual only');
  });

  it('gives each mark gradients of its own, which its shapes point at', () => {
    const { container } = render(
      <>
        <RitualMark />
        <RitualMark />
      </>,
    );
    const ids = [...container.querySelectorAll('linearGradient')].map((g) => g.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    for (const svg of container.querySelectorAll('svg')) {
      const own = [...svg.querySelectorAll('linearGradient')].map((g) => `url(#${g.id})`);
      const used = [...svg.querySelectorAll('[fill^="url"], [stroke^="url"]')].map(
        (el) => el.getAttribute('fill') ?? el.getAttribute('stroke'),
      );
      expect(used.length).toBeGreaterThan(0);
      for (const ref of used) expect(own).toContain(ref);
    }
  });
});
