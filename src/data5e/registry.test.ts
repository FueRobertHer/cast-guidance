import { describe, expect, it } from 'vitest';
import {
  computeRegistrySignature,
  homebrewSourceAbbreviations,
  homebrewSourceNames,
} from './registry';

describe('computeRegistrySignature', () => {
  it('is stable regardless of input order', () => {
    const a = computeRegistrySignature('v1', ['b.json', 'a.json'], [{ id: '2' }, { id: '1' }]);
    const b = computeRegistrySignature('v1', ['a.json', 'b.json'], [{ id: '1' }, { id: '2' }]);
    expect(a).toBe(b);
  });

  it('changes when a homebrew file revision bumps (editable edit, same id)', () => {
    const before = computeRegistrySignature('v1', ['a.json'], [{ id: 'brew-1', rev: 0 }]);
    const after = computeRegistrySignature('v1', ['a.json'], [{ id: 'brew-1', rev: 1 }]);
    expect(after).not.toBe(before);
  });

  it('changes when the data tag changes, even over the same files', () => {
    // Releases share their file lists, so a signature of paths alone served
    // the registry of the release an install had just replaced.
    expect(computeRegistrySignature('v1', ['a.json'], [])).not.toBe(
      computeRegistrySignature('v2', ['a.json'], []),
    );
  });

  it('treats a missing rev as 0', () => {
    expect(computeRegistrySignature('v1', ['a.json'], [{ id: 'brew-1' }])).toBe(
      computeRegistrySignature('v1', ['a.json'], [{ id: 'brew-1', rev: 0 }]),
    );
  });

  it('changes when the cached file set changes', () => {
    const one = computeRegistrySignature('v1', ['a.json'], []);
    const two = computeRegistrySignature('v1', ['a.json', 'b.json'], []);
    expect(one).not.toBe(two);
  });

  it('changes when a homebrew file is added or removed', () => {
    const none = computeRegistrySignature('v1', ['a.json'], []);
    const one = computeRegistrySignature('v1', ['a.json'], [{ id: 'brew-1', rev: 3 }]);
    expect(none).not.toBe(one);
  });

  it('changes with the content scope over the same files, and reads as before for all game data', () => {
    const brews = [{ id: 'brew-1', rev: 2 }];
    const before = computeRegistrySignature('v1', ['a.json'], brews);
    expect(computeRegistrySignature('v1', ['a.json'], brews, [], 'full')).toBe(before);
    const free = computeRegistrySignature('v1', ['a.json'], brews, [], 'srd');
    expect(free).not.toBe(before);
    expect(free).toBe(`${before}|scope:srd`);
  });
});

const brew = (sources: unknown) => ({ json: { _meta: { sources } } });

describe('homebrewSourceNames', () => {
  it('reads the title a brew gives itself', () => {
    const names = homebrewSourceNames([
      brew([{ json: 'F', abbreviation: 'F', full: 'Flame Sword Homebrew' }]),
    ]);
    expect(names.get('F')).toBe('Flame Sword Homebrew');
  });

  it('collects every source in every file', () => {
    const names = homebrewSourceNames([
      brew([
        { json: 'A', full: 'Anna Brews' },
        { json: 'B', full: 'Bob Brews' },
      ]),
      brew([{ json: 'C', full: 'Cass Brews' }]),
    ]);
    expect([...names.entries()]).toEqual([
      ['A', 'Anna Brews'],
      ['B', 'Bob Brews'],
      ['C', 'Cass Brews'],
    ]);
  });

  it('falls back to the abbreviation when there is no full title', () => {
    expect(homebrewSourceNames([brew([{ json: 'HB', abbreviation: 'Bob' }])]).get('HB')).toBe(
      'Bob',
    );
  });

  it('skips titles that are just the code again', () => {
    // The common case for an in-app file: abbreviation and id are the same
    // string, and "F" expanding to "F" is not worth a lookup hit.
    expect(homebrewSourceNames([brew([{ json: 'F', abbreviation: 'F' }])]).size).toBe(0);
  });

  it('ignores files whose metadata is missing or malformed', () => {
    const names = homebrewSourceNames([
      { json: undefined },
      { json: 'not an object' },
      { json: {} },
      { json: { _meta: null } },
      { json: { _meta: { sources: 'nope' } } },
      brew([null, 42, { full: 'no code' }, { json: '', full: 'empty code' }]),
    ]);
    expect(names.size).toBe(0);
  });
});

describe('homebrewSourceAbbreviations', () => {
  it('reads the short name a file gives each of its books', () => {
    const short = homebrewSourceAbbreviations([
      brew([
        { json: 'FCValdasSpireOfSecrets', abbreviation: 'VSoS', full: "Valda's Spire of Secrets" },
        { json: 'FCEmberCodex', abbreviation: ' EC ' },
      ]),
    ]);
    expect([...short.entries()]).toEqual([
      ['FCValdasSpireOfSecrets', 'VSoS'],
      ['FCEmberCodex', 'EC'],
    ]);
  });

  it('skips one that is empty, not text, or the code again in any case', () => {
    const short = homebrewSourceAbbreviations([
      brew([
        { json: 'F', abbreviation: 'F' },
        { json: 'Gx', abbreviation: 'GX' },
        { json: 'H', abbreviation: '  ' },
        { json: 'I', abbreviation: 7 },
        { json: '', abbreviation: 'J' },
      ]),
      { json: { _meta: { sources: 'nope' } } },
    ]);
    expect(short.size).toBe(0);
  });

  it("takes the last file's for a code two files shorten differently, as titles do", () => {
    const off = brew([{ json: 'FCBook', abbreviation: 'BK', full: 'Old Book' }]);
    const on = brew([{ json: 'FCBook', abbreviation: 'VSoS', full: 'New Book' }]);
    expect(homebrewSourceAbbreviations([off, on]).get('FCBook')).toBe('VSoS');
    expect(homebrewSourceNames([off, on]).get('FCBook')).toBe('New Book');
  });
});
