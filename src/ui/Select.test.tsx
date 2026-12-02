// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import { Select, ShelvedOptions } from './Select';

afterEach(cleanup);

const option = (e: Entity) => (
  <option key={`${String(e.name)}|${String(e.source)}`} value={String(e.name)}>
    {String(e.name)}
  </option>
);

/** Each option's text, with the group it sits in when it has one. */
function shape(): string[] {
  return [...screen.getByRole('combobox').querySelectorAll('option')].map((o) => {
    const group = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : '';
    return group === '' ? (o.textContent ?? '') : `${group}: ${o.textContent ?? ''}`;
  });
}

describe('ShelvedOptions', () => {
  it('lists the main books first and the rest under More books, each in the order given', () => {
    const entries: Entity[] = [
      { name: 'Warrior', source: 'WoW' },
      { name: 'Fighter', source: 'XPHB' },
      { name: 'Skeleton', source: 'DMG', traitTags: ['NPC Race'] },
      { name: 'Artificer', source: 'TCE' },
    ];
    render(
      <Select aria-label="Class" defaultValue="">
        <option value="">Pick a class</option>
        <ShelvedOptions entries={entries} option={option} />
      </Select>,
    );
    expect(shape()).toEqual([
      'Pick a class',
      'Fighter',
      'Artificer',
      'More books: Warrior',
      'More books: Skeleton',
    ]);
  });

  it('has no group when every entry is from one shelf', () => {
    render(
      <Select aria-label="Class" defaultValue="">
        <ShelvedOptions
          entries={[
            { name: 'Warrior', source: 'WoW' },
            { name: 'Mage', source: 'WoW' },
          ]}
          option={option}
        />
      </Select>,
    );
    expect(shape()).toEqual(['Warrior', 'Mage']);
  });
});
