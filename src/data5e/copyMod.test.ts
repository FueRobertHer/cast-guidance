import { describe, expect, it } from 'vitest';
import {
  applyMod,
  type CopyModWarning,
  compileModRegex,
  type Entity,
  expandVersions,
  MAX_REPLACE_STRING_LENGTH,
  MAX_REPLACE_WORK,
  MAX_VERSIONS_PER_ENTITY,
  resolveCopies,
  textOf,
  uidOf,
  withReplaceBudget,
} from './copyMod';
import { EntityRegistry, mergeHomebrew, normalizeDataset } from './normalize';

const noWarn = (message: string) => {
  throw new Error(`unexpected warning: ${message}`);
};

describe('applyMod', () => {
  it('appendArr appends items (creating the array if missing)', () => {
    const t: Entity = { entries: [{ name: 'A' }] };
    applyMod(t, { entries: { mode: 'appendArr', items: [{ name: 'B' }] } }, noWarn);
    expect(t.entries).toEqual([{ name: 'A' }, { name: 'B' }]);

    const empty: Entity = {};
    applyMod(empty, { tags: { mode: 'appendArr', items: 'x' } }, noWarn);
    expect(empty.tags).toEqual(['x']);
  });

  it('appendIfNotExistsArr appends only the items not already there', () => {
    const t: Entity = { property: ['F|XPHB', 'Evo|AU'] };
    applyMod(
      t,
      { property: { mode: 'appendIfNotExistsArr', items: ['Evo|AU', 'L|XPHB'] } },
      noWarn,
    );
    expect(t.property).toEqual(['F|XPHB', 'Evo|AU', 'L|XPHB']);

    const empty: Entity = {};
    applyMod(empty, { property: { mode: 'appendIfNotExistsArr', items: 'Evo|AU' } }, noWarn);
    expect(empty.property).toEqual(['Evo|AU']);
  });

  it('appendIfNotExistsArr compares deeply, keys in any order and arrays in order', () => {
    const t: Entity = { entries: [{ name: 'A', v: [1, 2] }, 1] };
    applyMod(
      t,
      {
        entries: {
          mode: 'appendIfNotExistsArr',
          items: [{ v: [1, 2], name: 'A' }, { name: 'A', v: [2, 1] }, 1, '1'],
        },
      },
      noWarn,
    );
    expect(t.entries).toEqual([{ name: 'A', v: [1, 2] }, 1, { name: 'A', v: [2, 1] }, '1']);
  });

  it('appendIfNotExistsArr keeps -0 apart from 0, as 5etools does', () => {
    const t: Entity = { nums: [0] };
    applyMod(t, JSON.parse('{"nums": {"mode": "appendIfNotExistsArr", "items": [-0, 0]}}'), noWarn);
    const nums = t.nums as number[];
    expect(nums).toHaveLength(2);
    expect(Object.is(nums[1], -0)).toBe(true);
  });

  it('appendIfNotExistsArr checks items against the array, not against each other', () => {
    const t: Entity = { tags: ['a'] };
    applyMod(t, { tags: { mode: 'appendIfNotExistsArr', items: ['b', 'b', 'a'] } }, noWarn);
    expect(t.tags).toEqual(['a', 'b', 'b']);
  });

  it('prependArr and insertArr place items correctly', () => {
    const t: Entity = { entries: ['b', 'd'] };
    applyMod(t, { entries: { mode: 'prependArr', items: 'a' } }, noWarn);
    applyMod(t, { entries: { mode: 'insertArr', index: 2, items: 'c' } }, noWarn);
    expect(t.entries).toEqual(['a', 'b', 'c', 'd']);
  });

  it('removeArr removes by name, names array, and index', () => {
    const t: Entity = { entries: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] };
    applyMod(t, { entries: { mode: 'removeArr', names: 'B' } }, noWarn);
    expect(t.entries).toEqual([{ name: 'A' }, { name: 'C' }]);
    applyMod(t, { entries: { mode: 'removeArr', names: ['A', 'C'] } }, noWarn);
    expect(t.entries).toEqual([]);

    const u: Entity = { list: ['x', 'y'] };
    applyMod(u, { list: { mode: 'removeArr', index: 0 } }, noWarn);
    expect(u.list).toEqual(['y']);
  });

  it('replaceArr replaces a named entry with one or more items', () => {
    const t: Entity = { entries: [{ name: 'Old', v: 1 }, { name: 'Keep' }] };
    applyMod(
      t,
      { entries: { mode: 'replaceArr', replace: 'Old', items: { name: 'New', v: 2 } } },
      noWarn,
    );
    expect(t.entries).toEqual([{ name: 'New', v: 2 }, { name: 'Keep' }]);
  });

  it('replaceArr warns when the target is missing', () => {
    const warnings: string[] = [];
    const t: Entity = { entries: [] };
    applyMod(
      t,
      { entries: { mode: 'replaceArr', replace: 'Nope', items: 'x' } },
      (m) => void warnings.push(m),
    );
    expect(warnings[0]).toMatch(/replaceArr target not found/);
  });

  it('replaceArr finds a target by regex against a string entry, as 5etools does', () => {
    // ICC's upgraded Ashen Bands (v2.41.0) replace the base ring's last line.
    const t: Entity = { entries: ['Lore.', 'While wearing this ring, a thing.'] };
    applyMod(
      t,
      {
        entries: {
          mode: 'replaceArr',
          replace: { regex: '^While wearing this ring,' },
          items: 'While wearing this ring, a better thing.',
        },
      },
      noWarn,
    );
    expect(t.entries).toEqual(['Lore.', 'While wearing this ring, a better thing.']);
  });

  it("replaceArr matches a regex against a named entry's name, with the file's flags", () => {
    const t: Entity = { entries: ['old trait text', { name: 'Old Trait', v: 1 }] };
    applyMod(
      t,
      {
        entries: {
          mode: 'replaceArr',
          replace: { regex: '^old trait$', flags: 'i' },
          items: { name: 'New Trait', v: 2 },
        },
      },
      noWarn,
    );
    expect(t.entries).toEqual(['old trait text', { name: 'New Trait', v: 2 }]);
  });

  it('replaceArr refuses a regex that backtracks catastrophically', () => {
    const warnings: string[] = [];
    const t: Entity = { entries: ['aaa'] };
    applyMod(
      t,
      { entries: { mode: 'replaceArr', replace: { regex: '(a+)+$' }, items: 'X' } },
      (m) => void warnings.push(m),
    );
    expect(t.entries).toEqual(['aaa']);
    expect(warnings).toEqual([expect.stringMatching(/replaceArr pattern refused/)]);
  });

  it('replaceArr stops a regex search at an entry it cannot read, rather than replace a later one', () => {
    const warnings: string[] = [];
    const long = `Trait ${'x'.repeat(MAX_REPLACE_STRING_LENGTH)}`;
    const t: Entity = { entries: [long, 'Trait short'] };
    applyMod(
      t,
      { entries: { mode: 'replaceArr', replace: { regex: '^Trait' }, items: 'X' } },
      (m) => void warnings.push(m),
    );
    // 5etools would replace the first entry; skipping it must not replace the second.
    expect(t.entries).toEqual([long, 'Trait short']);
    expect(warnings).toEqual([expect.stringMatching(/replaceArr search on "entries" stopped/)]);
  });

  it('replaceArr reads a truthy name and skips an empty one, as 5etools does', () => {
    const t: Entity = { entries: [{ name: '' }, { name: 123 }, 'abc'] };
    applyMod(
      t,
      { entries: { mode: 'replaceArr', replace: { regex: '^\\d+$|^abc$' }, items: 'X' } },
      noWarn,
    );
    expect(t.entries).toEqual([{ name: '' }, 'X', 'abc']);
  });

  it('replaceArr treats an empty regex as absent, as 5etools does', () => {
    const t: Entity = { entries: ['a', 'b'] };
    applyMod(
      t,
      { entries: { mode: 'replaceArr', replace: { regex: '', index: 1 }, items: 'X' } },
      noWarn,
    );
    expect(t.entries).toEqual(['a', 'X']);
  });

  it('replaceArr searches by regex on the same work budget as replaceTxt', () => {
    const chunk = `dwarf ${'x'.repeat(MAX_REPLACE_STRING_LENGTH - 6)}`;
    const fits = Math.floor(MAX_REPLACE_WORK / (chunk.length * chunk.length));
    const spend: Entity = { entries: Array.from({ length: fits }, () => chunk) };
    const search: Entity = { entries: [chunk] };
    const warnings: string[] = [];
    withReplaceBudget(() => {
      applyMod(
        spend,
        { entries: { mode: 'replaceTxt', replace: 'dwarf\\w*', with: 'gnome' } },
        (m) => void warnings.push(m),
      );
      applyMod(
        search,
        { entries: { mode: 'replaceArr', replace: { regex: '^dwarf\\w*' }, items: 'X' } },
        (m) => void warnings.push(m),
      );
    });
    expect(search.entries).toEqual([chunk]);
    expect(warnings).toEqual([
      expect.stringMatching(/replaceArr search on "entries" stopped at the end of the work budget/),
    ]);
  });

  it('replaceTxt rewrites strings recursively', () => {
    const t: Entity = { entries: ['a dwarf walks', { name: 'X', entries: ['dwarf again'] }] };
    applyMod(t, { entries: { mode: 'replaceTxt', replace: 'dwarf', with: 'gnome' } }, noWarn);
    expect(t.entries).toEqual(['a gnome walks', { name: 'X', entries: ['gnome again'] }]);
  });

  it('replaceTxt is always global, as in 5etools, with the file flags added', () => {
    // The one official pattern: `{ replace: 'Goblins', flags: 'i' }`. 5etools
    // builds it as `new RegExp(replace, 'g' + flags)`, so every match changes.
    const t: Entity = { entries: ['goblins and GOBLINS'] };
    applyMod(
      t,
      { entries: { mode: 'replaceTxt', replace: 'Goblins', flags: 'i', with: 'Kobolds' } },
      noWarn,
    );
    expect(t.entries).toEqual(['Kobolds and Kobolds']);
  });

  it('replaceTxt keeps a doubled g from making the pattern invalid', () => {
    const t: Entity = { entries: ['a-a'] };
    applyMod(t, { entries: { mode: 'replaceTxt', replace: 'a', flags: 'gg', with: 'b' } }, noWarn);
    expect(t.entries).toEqual(['b-b']);
  });

  it('replaceTxt refuses a pattern that backtracks catastrophically', () => {
    const warnings: string[] = [];
    const t: Entity = { entries: ['aaa'] };
    applyMod(
      t,
      { entries: { mode: 'replaceTxt', replace: '(a+)+$', with: 'X' } },
      (m) => void warnings.push(m),
    );
    expect(t.entries).toEqual(['aaa']);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/replaceTxt pattern refused/);
  });

  it('replaceTxt refuses a backreference', () => {
    const warnings: string[] = [];
    const t: Entity = { entries: ['aa'] };
    applyMod(
      t,
      { entries: { mode: 'replaceTxt', replace: '(a)\\1', with: 'X' } },
      (m) => void warnings.push(m),
    );
    expect(t.entries).toEqual(['aa']);
    expect(warnings[0]).toMatch(/backreference/);
  });

  it('replaceTxt leaves strings past the length cap alone, and says so', () => {
    const warnings: string[] = [];
    const long = `dwarf ${'x'.repeat(MAX_REPLACE_STRING_LENGTH)}`;
    const t: Entity = { entries: ['a dwarf', long] };
    applyMod(
      t,
      { entries: { mode: 'replaceTxt', replace: 'dwarf', with: 'gnome' } },
      (m) => void warnings.push(m),
    );
    expect(t.entries).toEqual(['a gnome', long]);
    expect(warnings[0]).toMatch(/skipped 1 string/);
  });

  it('replaceTxt charges a repeating pattern by length squared and stops at the budget', () => {
    const warnings: string[] = [];
    const chunk = `dwarf ${'x'.repeat(MAX_REPLACE_STRING_LENGTH - 6)}`;
    const perString = chunk.length * chunk.length;
    const fits = Math.floor(MAX_REPLACE_WORK / perString);
    const t: Entity = { entries: Array.from({ length: fits + 2 }, () => chunk) };
    applyMod(
      t,
      { entries: { mode: 'replaceTxt', replace: 'dwarf\\w*', with: 'gnome' } },
      (m) => void warnings.push(m),
    );
    const out = t.entries as string[];
    expect(out[0]?.startsWith('gnome ')).toBe(true);
    expect(out[fits - 1]?.startsWith('gnome ')).toBe(true);
    expect(out[fits]?.startsWith('dwarf')).toBe(true);
    expect(warnings[0]).toMatch(/work budget used up/);
  });

  it('replaceTxt draws every operation in a merge from one budget', () => {
    const chunk = `dwarf ${'x'.repeat(MAX_REPLACE_STRING_LENGTH - 6)}`;
    const fits = Math.floor(MAX_REPLACE_WORK / (chunk.length * chunk.length));
    const op = { entries: { mode: 'replaceTxt', replace: 'dwarf\\w*', with: 'gnome' } };
    const first: Entity = { entries: Array.from({ length: fits }, () => chunk) };
    const second: Entity = { entries: [chunk] };
    const warnings: string[] = [];
    withReplaceBudget(() => {
      applyMod(first, op, (m) => void warnings.push(m));
      applyMod(second, op, (m) => void warnings.push(m));
    });
    // A fresh budget per operation would have let the second one run.
    expect((second.entries as string[])[0]?.startsWith('dwarf')).toBe(true);
    expect(warnings).toEqual([expect.stringMatching(/work budget used up/)]);
  });

  it('sets scalar and object props without a mode', () => {
    const t: Entity = { speed: 25 };
    applyMod(t, { speed: 35, size: ['M'] }, noWarn);
    expect(t.speed).toBe(35);
    expect(t.size).toEqual(['M']);
  });

  it('warns on unknown modes and continues', () => {
    const warnings: string[] = [];
    const t: Entity = { entries: ['keep'] };
    applyMod(t, { entries: { mode: 'quantumFlip' } }, (m) => void warnings.push(m));
    expect(warnings[0]).toMatch(/unknown _mod mode "quantumFlip"/);
    expect(t.entries).toEqual(['keep']);
  });
});

describe('resolveCopies', () => {
  const byUid = (list: Entity[]) => (copy: { name?: string; source?: string }) =>
    list.find((e) => uidOf(e) === `${copy.name}|${copy.source}`.toLowerCase());

  it('copies target props, overlays own, applies mods, strips meta keys', () => {
    const target: Entity = {
      name: 'Testrace',
      source: 'TST',
      page: 10,
      speed: 30,
      reprintedAs: ['Testrace|TS2'],
      entries: [{ name: 'Trait A' }],
    };
    const copy: Entity = {
      name: 'Copyrace',
      source: 'TST',
      page: 99,
      _copy: {
        name: 'Testrace',
        source: 'TST',
        _mod: { entries: { mode: 'appendArr', items: { name: 'Trait B' } } },
      },
    };
    const all = [target, copy];
    const warnings = resolveCopies(all, byUid(all), 'race');
    expect(warnings).toEqual([]);
    expect(copy.name).toBe('Copyrace');
    expect(copy.page).toBe(99); // own prop wins
    expect(copy.speed).toBe(30); // inherited
    expect(copy.reprintedAs).toBeUndefined(); // meta key stripped
    expect(copy.entries).toEqual([{ name: 'Trait A' }, { name: 'Trait B' }]);
    expect(copy._copy).toBeUndefined();
  });

  it('honors _preserve', () => {
    const target: Entity = { name: 'A', source: 'S', reprintedAs: ['A|S2'] };
    const copy: Entity = {
      name: 'B',
      source: 'S',
      _copy: { name: 'A', source: 'S', _preserve: { reprintedAs: true } },
    };
    resolveCopies([target, copy], byUid([target, copy]), 't');
    expect(copy.reprintedAs).toEqual(['A|S2']);
  });

  it('resolves copy-of-copy chains', () => {
    const a: Entity = { name: 'A', source: 'S', speed: 30 };
    const b: Entity = { name: 'B', source: 'S', _copy: { name: 'A', source: 'S' } };
    const c: Entity = { name: 'C', source: 'S', _copy: { name: 'B', source: 'S' } };
    const all = [c, b, a]; // deliberately out of order
    const warnings = resolveCopies(all, byUid(all), 't');
    expect(warnings).toEqual([]);
    expect(c.speed).toBe(30);
  });

  it('adds a property once down a chain whose every link adds it', () => {
    // AU's evolving items (v2.39.0): each stage copies the last and adds the
    // Evolving property, which the first stage already has.
    const evolve = { property: { mode: 'appendIfNotExistsArr', items: 'Evo|AU' } };
    const three: Entity = { name: 'Three', source: 'S', property: ['F|XPHB', 'Evo|AU'] };
    const ten: Entity = {
      name: 'Ten',
      source: 'S',
      _copy: { name: 'Three', source: 'S', _mod: evolve },
    };
    const many: Entity = {
      name: 'Many',
      source: 'S',
      _copy: { name: 'Ten', source: 'S', _mod: evolve },
    };
    const rod: Entity = { name: 'Rod', source: 'S' };
    const vigilant: Entity = {
      name: 'Vigilant',
      source: 'S',
      _copy: { name: 'Rod', source: 'S', _mod: evolve },
    };
    const all = [many, ten, three, vigilant, rod];
    expect(resolveCopies(all, byUid(all), 'item')).toEqual([]);
    expect(many.property).toEqual(['F|XPHB', 'Evo|AU']);
    expect(ten.property).toEqual(['F|XPHB', 'Evo|AU']);
    expect(vigilant.property).toEqual(['Evo|AU']);
    expect(rod.property).toBeUndefined();
  });

  it('reports cycles as unresolved instead of hanging', () => {
    const a: Entity = { name: 'A', source: 'S', _copy: { name: 'B', source: 'S' } };
    const b: Entity = { name: 'B', source: 'S', _copy: { name: 'A', source: 'S' } };
    const warnings = resolveCopies([a, b], byUid([a, b]), 't');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]?.message).toMatch(/unresolved _copy/);
    expect(a._copy).toBeUndefined();
  });

  it('reports missing targets', () => {
    const a: Entity = { name: 'A', source: 'S', _copy: { name: 'Ghost', source: 'S' } };
    const warnings = resolveCopies([a], byUid([a]), 't');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain('Ghost');
  });

  it.each([null, 'A', ['A']])('skips a _copy of %j with a warning instead of throwing', (ref) => {
    // Homebrew is anyone's JSON, and the lookup reads `copy.name`: a null ref
    // used to throw out of here and take the whole registry with it.
    const a: Entity = { name: 'A', source: 'S' };
    const b: Entity = { name: 'B', source: 'S', speed: 25, _copy: ref };
    const warnings = resolveCopies([a, b], byUid([a, b]), 'feat');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toMatch(/feat: malformed _copy/);
    expect(b).toEqual({ name: 'B', source: 'S', speed: 25 });
  });

  it('costs one entity its copy, not the others theirs, when a lookup throws', () => {
    const a: Entity = { name: 'A', source: 'S', speed: 30 };
    const b: Entity = { name: 'B', source: 'S', _copy: { name: 'A', source: 'S' } };
    const bad: Entity = { name: 'C', source: 'S', _copy: { name: 'boom', source: 'S' } };
    const all = [a, b, bad];
    const warnings = resolveCopies(
      all,
      (copy) => {
        if (copy.name === 'boom') throw new Error('lookup failed');
        return byUid(all)(copy);
      },
      't',
    );
    expect(b.speed).toBe(30);
    expect(bad._copy).toBeUndefined();
    expect(warnings.map((w) => w.message)).toEqual(['t: could not resolve _copy: lookup failed']);
  });
});

describe('normalizeDataset subclass copies', () => {
  const subclassesOf = (files: Record<string, Entity[]>) => {
    const reg = normalizeDataset(
      new Map(Object.entries(files).map(([path, subclass]) => [path, { subclass }])),
    );
    return { reg, list: reg.byType('subclass') };
  };

  it('resolves a copy listed before a target that shares its name and source', () => {
    // WoW (v2.41.0): Swashbuckler|WoW for Rogue|WoW copies Swashbuckler|WoW
    // for Rogue|XPHB, and comes first in the file.
    const { reg, list } = subclassesOf({
      'class/class-rogue.json': [
        {
          name: 'Swashbuckler',
          source: 'WoW',
          className: 'Rogue',
          classSource: 'WoW',
          _copy: { name: 'Swashbuckler', source: 'WoW', className: 'Rogue', classSource: 'XPHB' },
        },
        {
          name: 'Swashbuckler',
          source: 'WoW',
          className: 'Rogue',
          classSource: 'XPHB',
          subclassFeatures: ['Panache|Rogue|XPHB|Swashbuckler|WoW|9'],
        },
      ],
    });
    expect(reg.warnings).toEqual([]);
    const copy = list.find((e) => e.classSource === 'WoW');
    expect(copy?.subclassFeatures).toEqual(['Panache|Rogue|XPHB|Swashbuckler|WoW|9']);
    expect(copy?._copy).toBeUndefined();
  });

  it('copies from the class the copy names when several share its name and source', () => {
    const { reg, list } = subclassesOf({
      'class/class-cleric.json': [
        { name: 'Shadow', source: 'S', className: 'Cleric', classSource: 'PHB', page: 1 },
        { name: 'Shadow', source: 'S', className: 'Cleric', classSource: 'XPHB', page: 2 },
      ],
      'class/class-priest.json': [
        {
          name: 'Shadow',
          source: 'S',
          className: 'Priest',
          classSource: 'WoW',
          _copy: {
            name: 'Shadow',
            source: 'S',
            className: 'Cleric',
            classSource: 'XPHB',
            _preserve: { page: true },
          },
        },
      ],
    });
    expect(reg.warnings).toEqual([]);
    expect(list.find((e) => e.className === 'Priest')?.page).toBe(2);
  });

  it('still finds a target by name and source when the copy names no class', () => {
    const { reg, list } = subclassesOf({
      'class/class-fighter.json': [
        { name: 'Copy', source: 'S', className: 'Fighter', _copy: { name: 'Base', source: 'S' } },
        {
          name: 'Base',
          source: 'S',
          className: 'Fighter',
          subclassFeatures: ['F|Fighter||Base|S|3'],
        },
      ],
    });
    expect(reg.warnings).toEqual([]);
    expect(list.find((e) => e.name === 'Copy')?.subclassFeatures).toEqual(['F|Fighter||Base|S|3']);
  });
});

describe('normalizeDataset subrace versions', () => {
  const raceFile = {
    race: [
      {
        name: 'Scaled',
        source: 'TST',
        entries: [
          { type: 'entries', name: 'Breath Weapon', entries: ['Exhale energy.'] },
          { type: 'entries', name: 'Languages', entries: ['Common.'] },
        ],
      },
    ],
    subrace: [
      {
        source: 'TST',
        raceName: 'Scaled',
        raceSource: 'TST',
        _versions: [
          {
            name: 'Scaled (Red)',
            source: 'TST',
            _mod: {
              entries: {
                mode: 'replaceArr',
                replace: 'Breath Weapon',
                items: { type: 'entries', name: 'Breath Weapon', entries: ['Exhale fire.'] },
              },
            },
          },
        ],
      },
    ],
  };

  it("builds an official subrace's versions against its race's traits", () => {
    const reg = normalizeDataset(new Map([['races.json', raceFile]]));
    const red = reg.get('subrace', 'Scaled (Red)', 'TST');
    expect(red?.entries).toEqual([
      { type: 'entries', name: 'Breath Weapon', entries: ['Exhale fire.'] },
    ]);
    expect(red?._raceTraitsRemoved).toEqual(['Breath Weapon']);
    expect(reg.warnings).toEqual([]);
  });

  it("builds a homebrew subrace's versions against its race's traits", () => {
    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['scaled', raceFile]]));
    expect(reg.get('subrace', 'Scaled (Red)', 'TST')?._raceTraitsRemoved).toEqual([
      'Breath Weapon',
    ]);
    expect(reg.warnings).toEqual([]);
  });

  it('builds the versions of a homebrew subrace of an official race', () => {
    const reg = normalizeDataset(new Map([['races.json', { race: raceFile.race }]]));
    mergeHomebrew(reg, new Map([['kin', { subrace: raceFile.subrace }]]));
    expect(reg.get('subrace', 'Scaled (Red)', 'TST')?._raceTraitsRemoved).toEqual([
      'Breath Weapon',
    ]);
    expect(reg.warnings).toEqual([]);
  });
});

describe('mergeHomebrew', () => {
  it('takes a target found in several other files from the earliest one', () => {
    const reg = normalizeDataset(new Map());
    mergeHomebrew(
      reg,
      new Map([
        ['older', { feat: [{ name: 'Base', source: 'HB', tag: 'older' }] }],
        ['newer', { feat: [{ name: 'Base', source: 'HB', tag: 'newer' }] }],
        ['user', { feat: [{ name: 'Child', source: 'U', _copy: { name: 'Base', source: 'HB' } }] }],
      ]),
    );
    expect(reg.get('feat', 'Child', 'U')?.tag).toBe('older');
  });

  it('lists an entry two files both have once, from the earlier file', () => {
    const reg = normalizeDataset(new Map());
    mergeHomebrew(
      reg,
      new Map([
        [
          'older',
          {
            spell: [{ name: 'Ember Lance', source: 'HB', tag: 'older' }],
            race: [{ name: 'Emberkin', source: 'HB', tag: 'older' }],
          },
        ],
        [
          'newer',
          {
            spell: [
              { name: 'ember lance', source: 'hb', tag: 'newer' },
              { name: 'Ember Ward', source: 'HB', tag: 'newer' },
            ],
            race: [
              {
                name: 'Emberkin',
                source: 'HB',
                _versions: [{ name: 'Emberkin; Ashen', source: 'HB' }],
              },
            ],
          },
        ],
      ]),
    );
    expect(reg.byType('spell').map((e) => `${String(e.name)} ${String(e.tag)}`)).toEqual([
      'Ember Lance older',
      'Ember Ward newer',
    ]);
    // The later copy is gone whole: no versions of it either.
    expect(reg.byType('race').map((e) => e.name)).toEqual(['Emberkin']);
    expect(reg.sourceCounts().get('HB')).toBe(3);
  });

  it('keeps entries that share a name and source on purpose, and repeats within a file', () => {
    const reg = normalizeDataset(new Map());
    const asi = (className: string, level: number) => ({
      name: 'Ability Score Improvement',
      source: 'HB',
      className,
      classSource: 'HB',
      level,
    });
    mergeHomebrew(
      reg,
      new Map([
        ['older', { classFeature: [asi('Warden', 4)] }],
        [
          'newer',
          {
            classFeature: [asi('Warden', 4), asi('Seer', 4)],
            feat: [
              { name: 'Twice', source: 'HB', tag: 1 },
              { name: 'Twice', source: 'HB', tag: 2 },
            ],
          },
        ],
      ]),
    );
    expect(reg.byType('classFeature')).toHaveLength(3);
    expect(reg.byType('feat')).toHaveLength(2);
  });

  it('finds an entry that took its name from its own copy', () => {
    const reg = normalizeDataset(
      new Map([['feats.json', { feat: [{ name: 'Alert', source: 'PHB', tag: 'official' }] }]]),
    );
    mergeHomebrew(
      reg,
      new Map([
        [
          'brew',
          {
            feat: [
              // No name of its own: it becomes Alert|HB once its copy resolves.
              { source: 'HB', _copy: { name: 'Alert', source: 'PHB' } },
              { name: 'Kid', source: 'HB', _copy: { name: 'Alert', source: 'HB' } },
            ],
          },
        ],
      ]),
    );
    expect(reg.get('feat', 'Kid', 'HB')?.tag).toBe('official');
  });

  it('looks copy targets up by index, not by scanning official data per copy', () => {
    // Runs on every registry rebuild. Counting reads of the official entries'
    // names is a timing-free guard: a scan reads every name per lookup, an
    // index reads each once to build plus once per copy (the clone).
    let reads = 0;
    const officialCount = 1000;
    const official = Array.from({ length: officialCount }, (_, i) => {
      const e: Entity = { source: 'PHB', level: 1 };
      Object.defineProperty(e, 'name', {
        enumerable: true,
        get: () => {
          reads++;
          return `Spell ${i}`;
        },
      });
      return e;
    });
    const reg = new EntityRegistry();
    reg.addAll('spell', official);
    reads = 0;
    const copies = 200;
    mergeHomebrew(
      reg,
      new Map([
        [
          'brew',
          {
            spell: Array.from({ length: copies }, (_, i) => ({
              name: `Copy ${i}`,
              source: 'HB',
              _copy: { name: `Spell ${officialCount - 1}`, source: 'PHB' },
            })),
          },
        ],
      ]),
    );
    expect(reg.get('spell', 'Copy 0', 'HB')?.level).toBe(1);
    expect(reads).toBeLessThan(3 * (officialCount + copies));
  });

  it('resolves a copy from its own file before official data or another file', () => {
    const reg = normalizeDataset(
      new Map([['feats.json', { feat: [{ name: 'Alert', source: 'PHB', tag: 'official' }] }]]),
    );
    mergeHomebrew(
      reg,
      new Map([
        [
          'older',
          {
            feat: [
              { name: 'Base', source: 'HB', tag: 'older file' },
              { name: 'Alert', source: 'PHB', tag: 'older file' },
            ],
          },
        ],
        [
          'newer',
          {
            feat: [
              { name: 'Base', source: 'HB', tag: 'own file' },
              { name: 'Child', source: 'HB2', _copy: { name: 'Base', source: 'HB' } },
              { name: 'Kid', source: 'HB2', _copy: { name: 'Alert', source: 'PHB' } },
            ],
          },
        ],
      ]),
    );
    expect(reg.get('feat', 'Child', 'HB2')?.tag).toBe('own file');
    expect(reg.get('feat', 'Kid', 'HB2')?.tag).toBe('official');
    // Precedence is still merge order: the older file keeps Base|HB.
    expect(reg.get('feat', 'Base', 'HB')?.tag).toBe('older file');
  });

  it('keeps the registry when a homebrew entity carries a null _copy', () => {
    const reg = normalizeDataset(
      new Map([['feats.json', { feat: [{ name: 'Alert', source: 'PHB' }] }]]),
    );
    mergeHomebrew(
      reg,
      new Map([
        [
          'brew',
          {
            feat: [
              { name: 'X', source: 'HB', _copy: null },
              { name: 'Y', source: 'HB' },
            ],
          },
        ],
      ]),
    );
    expect(reg.byType('feat').map((f) => f.name)).toEqual(['Alert', 'X', 'Y']);
    expect(reg.warnings.some((w) => w.message.includes('malformed _copy'))).toBe(true);
  });

  it('keeps the registry when a name is something String() refuses', () => {
    // `{"toString": 1}` is valid JSON. Turning it into an identity threw a
    // TypeError out of the registry's index, and out of the warning written
    // for the entity's malformed `_copy` on the way.
    const odd = { toString: 1 };
    const reg = normalizeDataset(new Map());
    mergeHomebrew(
      reg,
      new Map([
        [
          'brew',
          {
            feat: [
              { name: odd, source: 'HB', _copy: null },
              { name: 'Y', source: 'HB', _copy: { name: odd, source: 'HB' } },
            ],
          },
        ],
      ]),
    );
    // The registry stands. The first feat has no name to list it by, so the
    // merge leaves it out (normalize.hostile.test.ts); the copy that finds
    // nothing by that name stays.
    expect(reg.byType('feat').map((e) => e.name)).toEqual(['Y']);
    expect(reg.warnings.map((w) => w.entity)).toContain('?|hb');
  });
});

describe('resolveCopies with an unprintable target', () => {
  it('still reports the unresolved copy', () => {
    const a: Entity = { name: 'A', source: 'S', _copy: { name: { toString: 1 }, source: 'S' } };
    const warnings = resolveCopies([a], () => undefined, 't');
    expect(warnings.map((w) => w.message)).toEqual(['t: unresolved _copy target ?|S']);
  });
});

describe('textOf', () => {
  it('stringifies what String() can, and stands in for what it cannot', () => {
    expect(textOf('a')).toBe('a');
    expect(textOf(3)).toBe('3');
    expect(textOf({ toString: 1 })).toBe('?');
    expect(uidOf({ name: { toString: 1 }, source: 'HB' })).toBe('?|hb');
  });
});

describe('expandVersions', () => {
  it('substitutes a variable with a quote in it', () => {
    // Spliced raw into the template's JSON, the quote ended the string early
    // and the parse threw a SyntaxError out of the whole merge.
    const base: Entity = {
      name: 'Drake',
      source: 'HB',
      _versions: [
        {
          _abstract: { name: 'Drake ({{color}})', entries: ['A {{color}} \\\\ drake'] },
          _implementations: [{ _variables: { color: 'Red "Classic"' } }],
        },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const [v] = expandVersions(base, warnings);
    expect(warnings).toEqual([]);
    expect(v?.name).toBe('Drake (Red "Classic")');
    expect(v?.entries).toEqual(['A Red "Classic" \\\\ drake']);
  });

  it('costs one version that cannot be built, not the others', () => {
    // A pattern `String()` refuses no longer throws (it reads as "?"), so a
    // version too large to build stands in for one that cannot be.
    const vars: Record<string, string> = { a40: 'x' };
    for (let i = 0; i < 40; i++) vars[`a${i}`] = `{{a${i + 1}}}{{a${i + 1}}}`;
    const base: Entity = {
      name: 'Drake',
      source: 'HB',
      entries: ['text'],
      _versions: [
        {
          _abstract: { name: 'Bad', entries: ['{{a0}}'] },
          _implementations: [{ _variables: vars }],
        },
        { name: 'Good' },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const versions = expandVersions(base, warnings);
    expect(versions.map((v) => v.name)).toEqual(['Good']);
    expect(warnings.map((w) => w.message)).toEqual([
      expect.stringMatching(/^versions: a version could not be built/),
    ]);
  });

  it('expands plain versions with overlay + mods and marks _versionOf', () => {
    const base: Entity = {
      name: 'Testfolk',
      source: 'TST',
      speed: 30,
      entries: [{ name: 'Revelation', entries: ['base text'] }],
      _versions: [
        {
          name: 'Testfolk; Shadow',
          source: 'TST',
          _mod: {
            entries: {
              mode: 'replaceArr',
              replace: 'Revelation',
              items: { name: 'Revelation (Shadow)', entries: ['shadow text'] },
            },
          },
        },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const versions = expandVersions(base, warnings);
    expect(warnings).toEqual([]);
    expect(versions).toHaveLength(1);
    const v = versions[0] as Entity;
    expect(v.name).toBe('Testfolk; Shadow');
    expect(v.speed).toBe(30);
    expect(v.entries).toEqual([{ name: 'Revelation (Shadow)', entries: ['shadow text'] }]);
    expect(v._versionOf).toBe('testfolk|tst');
    expect(v._versions).toBeUndefined();
    expect(base._versions).toBeDefined(); // base untouched
  });

  it('materializes _abstract/_implementations with {{variable}} substitution', () => {
    const base: Entity = {
      name: 'Scaleborn',
      source: 'TST',
      entries: [{ name: 'Breath', entries: ['placeholder'] }],
      _versions: [
        {
          _abstract: {
            name: 'Scaleborn ({{color}})',
            source: 'TST',
            _mod: {
              entries: {
                mode: 'replaceArr',
                replace: 'Breath',
                items: { name: 'Breath', entries: ['deals {{damageType}} damage'] },
              },
            },
          },
          _implementations: [
            { _variables: { color: 'Black', damageType: 'acid' } },
            { _variables: { color: 'Red', damageType: 'fire' } },
          ],
        },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const versions = expandVersions(base, warnings);
    expect(versions.map((v) => v.name)).toEqual(['Scaleborn (Black)', 'Scaleborn (Red)']);
    const red = versions[1] as Entity;
    expect(red.entries).toEqual([{ name: 'Breath', entries: ['deals fire damage'] }]);
  });

  it('returns [] when there are no versions', () => {
    expect(expandVersions({ name: 'X', source: 'S' }, [])).toEqual([]);
  });

  it('caps how many entities one base expands into', () => {
    const base: Entity = {
      name: 'Manyfolk',
      source: 'TST',
      _versions: [
        {
          _abstract: { name: 'Manyfolk ({{n}})', source: 'TST' },
          _implementations: Array.from({ length: MAX_VERSIONS_PER_ENTITY + 10 }, (_, n) => ({
            _variables: { n },
          })),
        },
        { name: 'Manyfolk; Extra', source: 'TST' },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const versions = expandVersions(base, warnings);
    expect(versions).toHaveLength(MAX_VERSIONS_PER_ENTITY);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toMatch(/more than 64 versions/);
  });
});

describe('expandVersions of a subrace', () => {
  // Shaped like the PHB Dragonborn and its EGW subraces: each version's `_mod`
  // names race traits, since 5etools applies it to the race and subrace merged.
  const trait = (name: string, text: string, overwrite?: string): Entity => ({
    type: 'entries',
    name,
    entries: [text],
    ...(overwrite !== undefined ? { data: { overwrite } } : {}),
  });
  const raceTraits = (): unknown[] => [
    'Scaled folk are born of dragons.',
    trait('Age', 'Grows fast.'),
    trait('Draconic Ancestry', 'Choose a dragon.'),
    trait('Breath Weapon', 'Exhale energy of your ancestry.'),
    trait('Damage Resistance', 'Resist your ancestry.'),
    trait('Languages', 'Common and Draconic.'),
  ];
  const colours = (mod: Record<string, unknown>): Entity[] => [
    {
      _abstract: { name: 'Scaled ({{color}})', source: 'TST', _mod: mod },
      _implementations: [{ _variables: { color: 'Black', damageType: 'acid' }, resist: ['acid'] }],
    },
  ];
  const breath = trait('Breath Weapon', 'Exhale {{damageType}}.');

  it('applies a mod that names race traits to the race and subrace merged', () => {
    const race = raceTraits();
    const before = JSON.stringify(race);
    const base: Entity = {
      source: 'TST',
      raceName: 'Scaled',
      raceSource: 'TST',
      _versions: colours({
        entries: [
          { mode: 'removeArr', names: 'Draconic Ancestry' },
          { mode: 'replaceArr', replace: 'Breath Weapon', items: breath },
          {
            mode: 'replaceArr',
            replace: 'Damage Resistance',
            items: trait('Damage Resistance', 'Resist {{damageType}}.'),
          },
        ],
        traitTags: { mode: 'appendArr', items: 'Breath' },
      }),
    };
    const warnings: CopyModWarning[] = [];
    const [v] = expandVersions(base, warnings, race);
    expect(warnings).toEqual([]);
    expect(v?.name).toBe('Scaled (Black)');
    expect(v?.resist).toEqual(['acid']);
    expect(v?.traitTags).toEqual(['Breath']);
    expect(v?.entries).toEqual([
      trait('Breath Weapon', 'Exhale acid.'),
      trait('Damage Resistance', 'Resist acid.'),
    ]);
    expect(v?._raceTraitsRemoved).toEqual([
      'Draconic Ancestry',
      'Breath Weapon',
      'Damage Resistance',
    ]);
    expect(JSON.stringify(race)).toBe(before);
  });

  it('merges a trait that overwrites a race trait in its place, then applies the mod', () => {
    const base: Entity = {
      name: 'Bloodline',
      source: 'TST',
      raceName: 'Scaled',
      raceSource: 'TST',
      entries: [
        trait('Darkvision', 'See in the dark.'),
        trait('Forceful Presence', 'Advantage once.', 'damage resistance'),
        trait('Draconic Ancestry', 'Choose a dragon for the breath alone.', 'Draconic Ancestry'),
      ],
      _versions: colours({
        entries: [
          { mode: 'removeArr', names: 'Draconic Ancestry' },
          { mode: 'replaceArr', replace: 'Breath Weapon', items: breath },
        ],
      }),
    };
    const warnings: CopyModWarning[] = [];
    const [v] = expandVersions(base, warnings, raceTraits());
    expect(warnings).toEqual([]);
    expect((v?.entries as Entity[] | undefined)?.map((e) => e.name)).toEqual([
      'Breath Weapon',
      'Forceful Presence',
      'Darkvision',
    ]);
    expect(v?._raceTraitsRemoved).toEqual([
      'Draconic Ancestry',
      'Breath Weapon',
      'Damage Resistance',
    ]);
  });

  it("keeps a mod on the subrace's own traits as it was, removing no race trait", () => {
    const base: Entity = {
      name: 'Seaborn',
      source: 'TST',
      raceName: 'Scaled',
      raceSource: 'TST',
      entries: [
        trait('Swim', 'Swim 30.'),
        trait('Gills', 'Breathe water.'),
        trait('Languages', 'Common and Draconic.'),
      ],
      _versions: [
        {
          name: 'Seaborn; Reef',
          source: 'TST',
          _mod: {
            entries: { mode: 'replaceArr', replace: 'Swim', items: trait('Swim', 'Swim 40.') },
          },
        },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const [v] = expandVersions(base, warnings, raceTraits());
    expect(warnings).toEqual([]);
    expect(v?.entries).toEqual([
      trait('Swim', 'Swim 40.'),
      trait('Gills', 'Breathe water.'),
      trait('Languages', 'Common and Draconic.'),
    ]);
    expect(v?._raceTraitsRemoved).toBeUndefined();
  });

  it("drops a subrace's own trait its mod removed", () => {
    const base: Entity = {
      name: 'Seaborn',
      source: 'TST',
      raceName: 'Scaled',
      raceSource: 'TST',
      entries: [trait('Swim', 'Swim 30.')],
      _versions: [
        {
          name: 'Seaborn; Landbound',
          source: 'TST',
          _mod: { entries: { mode: 'removeArr', names: 'Swim' } },
        },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const [v] = expandVersions(base, warnings, raceTraits());
    expect(warnings).toEqual([]);
    expect(v?.entries).toEqual([]);
    expect(v?._raceTraitsRemoved).toBeUndefined();
  });

  it('keeps the race traits a replaceTxt only copied, and takes the one it changed', () => {
    const base: Entity = {
      source: 'TST',
      raceName: 'Scaled',
      raceSource: 'TST',
      _versions: colours({
        entries: { mode: 'replaceTxt', replace: 'energy of your ancestry', with: '{{damageType}}' },
      }),
    };
    const warnings: CopyModWarning[] = [];
    const [v] = expandVersions(base, warnings, raceTraits());
    expect(warnings).toEqual([]);
    expect(v?.entries).toEqual([trait('Breath Weapon', 'Exhale acid.')]);
    expect(v?._raceTraitsRemoved).toEqual(['Breath Weapon']);
  });

  it('reads a mod with no entries op against the subrace alone', () => {
    const base: Entity = {
      name: 'Seaborn',
      source: 'TST',
      raceName: 'Scaled',
      raceSource: 'TST',
      entries: [trait('Swim', 'Swim 30.')],
      _versions: [
        {
          name: 'Seaborn; Reef',
          source: 'TST',
          _mod: { traitTags: { mode: 'appendArr', items: 'Amphibious' } },
        },
      ],
    };
    const warnings: CopyModWarning[] = [];
    const [v] = expandVersions(base, warnings, raceTraits());
    expect(warnings).toEqual([]);
    expect(v?.entries).toEqual([trait('Swim', 'Swim 30.')]);
    expect(v?.traitTags).toEqual(['Amphibious']);
    expect(v?._raceTraitsRemoved).toBeUndefined();
  });

  it('still warns about a target neither the race nor the subrace has', () => {
    const base: Entity = {
      name: 'Bloodline',
      source: 'TST',
      _versions: [
        {
          name: 'Bloodline; Odd',
          source: 'TST',
          _mod: { entries: { mode: 'replaceArr', replace: 'Tail', items: breath } },
        },
      ],
    };
    const warnings: CopyModWarning[] = [];
    expandVersions(base, warnings, raceTraits());
    expect(warnings.map((w) => w.message)).toEqual([
      'versions: replaceArr target not found on "entries": "Tail"',
    ]);
  });
});

describe('compileModRegex', () => {
  const refused = (pattern: string) => !(compileModRegex(pattern) instanceof RegExp);

  it('accepts the patterns real data uses', () => {
    for (const p of [
      'Goblins',
      'dwarf',
      '\\(\\d+\\)',
      '[()+*]+',
      'a|b',
      '(?:the )?goblin',
      'x{2,5}',
    ]) {
      expect(refused(p), p).toBe(false);
    }
  });

  it('refuses nested and alternating quantified groups', () => {
    for (const p of ['(a+)+', '(a*)*b', '(a|aa)+', '(?:a+)*', '((a)+)+', '(a+){2}', '(a{1,3})+']) {
      expect(refused(p), p).toBe(true);
    }
  });

  it('allows a group that cannot repeat around a quantifier', () => {
    expect(refused('(\\d+)?')).toBe(false);
    expect(refused('(a+){1}')).toBe(false);
  });

  it('refuses backreferences, numbered and named', () => {
    expect(refused('(a)\\1')).toBe(true);
    expect(refused('(?<x>a)\\k<x>')).toBe(true);
  });

  it('allows one repeating quantifier, and a fixed count does not repeat', () => {
    expect(refused('\\bdwarf\\w*')).toBe(false);
    expect(refused('.{20}Q')).toBe(false);
    expect(refused('(?:ab){3}x+')).toBe(false);
  });

  it('refuses patterns that backtrack on ordinary prose', () => {
    // Each of these froze V8 for seconds on a single 1,200 character string.
    for (const p of [
      '.*.*.*q',
      '\\w+\\w+x',
      'a+b*',
      'a{1,8192}a{1,8192}x',
      `${'.?'.repeat(20)}.{20}Q`,
      'a?b?c?d?e?',
    ]) {
      expect(refused(p), p).toBe(true);
    }
    expect(refused('a?b?c?d?')).toBe(false);
  });

  it('refuses an overlong pattern', () => {
    expect(refused('a'.repeat(256))).toBe(false);
    expect(refused('a'.repeat(257))).toBe(true);
  });

  it('reads escapes and classes as atoms, not syntax', () => {
    // An escaped paren is a literal, and a quantifier inside a class is a
    // character: neither opens or quantifies a group.
    // Each has one real quantifier; the parens and stars around it are text.
    expect(refused('\\(a+\\)\\*')).toBe(false);
    expect(refused('[(*+]a+[)?]')).toBe(false);
  });

  it('refuses a pattern that does not compile, with the reason', () => {
    const out = compileModRegex('(a');
    expect(out).not.toBeInstanceOf(RegExp);
  });

  it('keeps only usable flags, always global', () => {
    const re = compileModRegex('a', 'gixdgv');
    expect(re).toBeInstanceOf(RegExp);
    expect((re as RegExp).flags).toBe('gi');
  });
});
