// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  advanceVolley,
  attackVolleyStore,
  clearCharVolleys,
  endVolley,
  markVolleyOnceUsed,
  startVolley,
  useVolley,
} from './attackVolley';

const ray = {
  key: 'c1|wizard|scorching ray',
  charId: 'c1',
  kind: 'spell' as const,
  label: 'Scorching Ray',
  unit: 'ray',
  total: 3,
  slotLevel: 2,
};

beforeEach(() => attackVolleyStore.setState({ volleys: {} }));
afterEach(cleanup);

const volleys = () => attackVolleyStore.getState().volleys;

describe('attack volleys', () => {
  it('starts after the first roll and counts each later one to the last', () => {
    startVolley(ray);
    expect(volleys()[ray.key]).toMatchObject({ made: 1, total: 3, onceBonusUsed: false });
    expect(advanceVolley(ray.key)).toMatchObject({ made: 2 });
    expect(volleys()[ray.key]?.made).toBe(2);
    // The last roll ends it, and says it was the last.
    expect(advanceVolley(ray.key)).toMatchObject({ made: 3, total: 3 });
    expect(volleys()[ray.key]).toBeUndefined();
    expect(advanceVolley(ray.key)).toBeUndefined();
  });

  it('keeps nothing for a volley whose first roll was its last', () => {
    startVolley({ ...ray, total: 1 });
    expect(volleys()).toEqual({});
  });

  it('notes the once-per-cast bonus once', () => {
    startVolley(ray);
    markVolleyOnceUsed(ray.key);
    expect(volleys()[ray.key]?.onceBonusUsed).toBe(true);
    const before = attackVolleyStore.getState();
    markVolleyOnceUsed(ray.key);
    markVolleyOnceUsed('nothing');
    expect(attackVolleyStore.getState()).toBe(before);
  });

  it('ends one early, and clears a character’s on a new turn or rest', () => {
    startVolley(ray);
    startVolley({
      ...ray,
      key: 'c1|flurry',
      kind: 'flurry',
      label: 'Flurry of Blows',
      unit: 'strike',
      total: 2,
    });
    startVolley({ ...ray, key: 'c2|ray', charId: 'c2' });
    endVolley(ray.key);
    expect(Object.keys(volleys())).toEqual(['c1|flurry', 'c2|ray']);
    clearCharVolleys('c1');
    expect(Object.keys(volleys())).toEqual(['c2|ray']);
    // Nothing to clear leaves the state as it was, so no screen re-renders.
    const before = attackVolleyStore.getState();
    clearCharVolleys('c1');
    endVolley('none');
    expect(attackVolleyStore.getState()).toBe(before);
  });

  it('re-renders a row as its volley moves on', () => {
    function Row() {
      const v = useVolley(ray.key);
      return createElement(
        'span',
        null,
        v === undefined ? 'none' : `${String(v.made)} of ${String(v.total)}`,
      );
    }
    render(createElement(Row));
    expect(screen.getByText('none')).toBeTruthy();
    act(() => startVolley(ray));
    expect(screen.getByText('1 of 3')).toBeTruthy();
    act(() => {
      advanceVolley(ray.key);
    });
    expect(screen.getByText('2 of 3')).toBeTruthy();
    act(() => clearCharVolleys('c1'));
    expect(screen.getByText('none')).toBeTruthy();
  });
});
