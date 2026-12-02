import { describe, expect, it } from 'vitest';
import { normalizeDataset } from '../data5e/normalize';
import { installedCheck, officialChecks, officialKeys, officialNames } from './official';

describe('officialNames', () => {
  it('names most entries by their own name only', () => {
    expect(officialNames('race', { name: 'Dwarf', source: 'PHB' })).toEqual(['dwarf']);
    expect(officialNames('spell', { name: 'Fireball', source: 'PHB' })).toEqual(['fireball']);
    // Items have versions too, which go by their own name.
    expect(
      officialNames('item', { name: 'Bag (Red)', source: 'XDMG', _versionOf: 'bag|xdmg' }),
    ).toEqual(['bag (red)']);
  });

  it('names a subrace as other apps name it as a race, never by its own name alone', () => {
    const names = officialNames('subrace', {
      name: 'Hill',
      source: 'PHB',
      raceName: 'Dwarf',
      raceSource: 'PHB',
    });
    expect(names).toEqual(expect.arrayContaining(['dwarf, hill', 'dwarf (hill)', 'hill dwarf']));
    expect(names).not.toContain('hill');
  });

  it('gives a nameless subrace, its race`s own base entry, no name', () => {
    expect(officialNames('subrace', { source: 'PHB', raceName: 'Tiefling' })).toEqual([]);
  });

  it('reads the race out of a subrace that carries it in its name', () => {
    const names = officialNames('subrace', {
      name: 'Dragonborn (Black)',
      source: 'PHB',
      raceName: 'Dragonborn',
    });
    expect(names).toEqual(
      expect.arrayContaining(['dragonborn (black)', 'dragonborn, black', 'black dragonborn']),
    );
  });

  it('names a 2024 lineage by its race and what it is, with or without the word', () => {
    const elf = officialNames('race', {
      name: 'Elf; High Elf Lineage',
      source: 'XPHB',
      _versionOf: 'elf|xphb',
    });
    expect(elf).toEqual(
      expect.arrayContaining([
        'elf; high elf lineage',
        'elf, high elf lineage',
        'elf, high',
        'elf (high)',
        'high elf',
      ]),
    );
    const tiefling = officialNames('race', {
      name: 'Tiefling; Abyssal Legacy',
      source: 'XPHB',
      _versionOf: 'tiefling|xphb',
    });
    expect(tiefling).toEqual(expect.arrayContaining(['tiefling, abyssal', 'abyssal tiefling']));
    const goliath = officialNames('race', {
      name: 'Goliath; Cloud Giant Ancestry',
      source: 'XPHB',
      _versionOf: 'goliath|xphb',
    });
    expect(goliath).toEqual(
      expect.arrayContaining(['goliath, cloud giant', 'cloud giant goliath']),
    );
  });

  it('names a subrace of a race in brackets as 5etools shows it', () => {
    const names = officialNames('subrace', {
      name: 'Joraga Nation',
      source: 'PSZ',
      raceName: 'Elf (Zendikar)',
      raceSource: 'PSZ',
    });
    expect(names).toContain('elf (zendikar; joraga nation)');
    expect(names).toContain('elf (zendikar), joraga nation');
    expect(names).not.toContain('joraga nation elf (zendikar)');
  });

  it('puts a qualifier with a semicolon after the race only, and names a variant without its label', () => {
    const names = officialNames('subrace', {
      name: 'Variant; Hellfire',
      source: 'SCAG',
      raceName: 'Tiefling',
    });
    expect(names).toEqual([
      'tiefling, variant; hellfire',
      'tiefling (variant; hellfire)',
      'tiefling, hellfire',
      'tiefling (hellfire)',
      'hellfire tiefling',
    ]);
  });

  it('names a Sword Coast half-elf by its descent', () => {
    const names = officialNames('subrace', {
      name: 'Variant; Drow Descent',
      source: 'SCAG',
      raceName: 'Half-Elf',
    });
    expect(names).toContain('half-elf, drow');
  });

  it('names a version of a race that does not carry the race`s name by its own name', () => {
    expect(officialNames('race', { name: 'Other', source: 'X', _versionOf: 'elf|xphb' })).toEqual([
      'other',
    ]);
  });

  it('expands parenthetical, slash, and canonical official subrace aliases', () => {
    expect(
      officialNames('subrace', { name: 'Dark (Drow)', source: 'PHB', raceName: 'Elf' }),
    ).toEqual(
      expect.arrayContaining([
        'elf, dark',
        'dark elf',
        'elf (dark)',
        'elf, drow',
        'drow elf',
        'elf (drow)',
      ]),
    );
    expect(officialNames('subrace', { name: 'Drow', source: 'PHB', raceName: 'Elf' })).toEqual(
      expect.arrayContaining(['elf, drow', 'elf, dark', 'dark elf', 'elf (dark)']),
    );
    expect(
      officialNames('subrace', { name: 'Deep/Svirfneblin', source: 'SCAG', raceName: 'Gnome' }),
    ).toEqual(
      expect.arrayContaining([
        'gnome, deep',
        'deep gnome',
        'gnome, svirfneblin',
        'svirfneblin gnome',
      ]),
    );
    expect(
      officialNames('subrace', {
        name: 'Variant; Moon Elf or Sun Elf Descent',
        source: 'SCAG',
        raceName: 'Half-Elf',
      }),
    ).toEqual(expect.arrayContaining(['half-elf, high elf', 'half-elf, high']));
    expect(
      officialNames('subrace', {
        name: 'Variant; Drow Descent',
        source: 'SCAG',
        raceName: 'Half-Elf',
      }),
    ).toEqual(expect.arrayContaining(['half-elf, drow', 'half-elf, dark elf', 'half-elf, dark']));
  });
});

describe('race and subrace deduplication (installedCheck & officialChecks)', () => {
  const reg = normalizeDataset(
    new Map([
      [
        'races.json',
        {
          race: [
            { name: 'Elf', source: 'PHB' },
            { name: 'Dwarf', source: 'PHB' },
            { name: 'Gnome', source: 'PHB' },
            { name: 'Half-Elf', source: 'PHB' },
            { name: 'Tiefling', source: 'PHB' },
            { name: 'Sea Elf', source: 'MPMM' },
            { name: 'Deep Gnome', source: 'MPMM' },
            { name: 'Elf', source: 'XPHB', edition: 'one' },
            {
              name: 'Elf; High Elf Lineage',
              source: 'XPHB',
              edition: 'one',
              _versionOf: 'elf|xphb',
            },
            { name: 'Elf; Drow Lineage', source: 'XPHB', edition: 'one', _versionOf: 'elf|xphb' },
            {
              name: 'Gnome; Forest Gnome Lineage',
              source: 'XPHB',
              edition: 'one',
              _versionOf: 'gnome|xphb',
            },
            {
              name: 'Tiefling; Abyssal Legacy',
              source: 'XPHB',
              edition: 'one',
              _versionOf: 'tiefling|xphb',
            },
          ],
          subrace: [
            { name: 'High', source: 'PHB', raceName: 'Elf', raceSource: 'PHB' },
            { name: 'Drow', source: 'PHB', raceName: 'Elf', raceSource: 'PHB' },
            { name: 'Hill', source: 'PHB', raceName: 'Dwarf', raceSource: 'PHB' },
            { name: 'Forest', source: 'PHB', raceName: 'Gnome', raceSource: 'PHB' },
            { name: 'Asmodeus', source: 'MTF', raceName: 'Tiefling', raceSource: 'PHB' },
            {
              name: 'Variant; Moon Elf or Sun Elf Descent',
              source: 'SCAG',
              raceName: 'Half-Elf',
              raceSource: 'PHB',
            },
            {
              name: 'Variant; Drow Descent',
              source: 'SCAG',
              raceName: 'Half-Elf',
              raceSource: 'PHB',
            },
            {
              name: 'Variant; Wood Elf Descent',
              source: 'SCAG',
              raceName: 'Half-Elf',
              raceSource: 'PHB',
            },
          ],
        },
      ],
    ]),
  );
  const direct = installedCheck(reg);
  const fromKeys = officialChecks(officialKeys(reg)).isInstalled;

  it('matches Fight Club comma, slash, parenthetical, ancestry, and bloodline subrace forms', () => {
    for (const check of [direct, fromKeys]) {
      expect(check('race', 'Elf, High', '2014')).toBe(true);
      expect(check('race', 'Elf, High', '2014', 'PHB')).toBe(true);
      expect(check('race', 'High Elf', '2014', 'PHB')).toBe(true);
      expect(check('race', 'Elf (High)', '2014', 'PHB')).toBe(true);
      expect(check('race', 'Elf, Dark', '2014')).toBe(true);
      expect(check('race', 'Elf, Dark', '2014', 'PHB')).toBe(true);
      expect(check('race', 'Elf, Drow / Dark', '2014')).toBe(true);
      expect(check('race', 'Elf, Drow / Dark', '2014', 'PHB')).toBe(true);
      expect(check('race', 'Dwarf, Hill', '2014', 'PHB')).toBe(true);
      expect(check('race', 'Gnome, Forest', '2014', 'PHB')).toBe(true);
      expect(check('race', 'Elf, Sea', '2014')).toBe(true);
      expect(check('race', 'Elf, Sea', '2014', 'MPMM')).toBe(true);
      expect(check('race', 'Gnome, Deep', '2014')).toBe(true);
      expect(check('race', 'Half-Elf, High Elf Ancestry', '2014')).toBe(true);
      expect(check('race', 'Half-Elf, High Elf Ancestry', '2014', 'SCAG')).toBe(true);
      expect(check('race', 'Half-Elf, Dark Elf Ancestry', '2014', 'SCAG')).toBe(true);
      expect(check('race', 'Half-Elf, Drow / Dark Elf Ancestry', '2014')).toBe(true);
      expect(check('race', 'Half-Elf, Wood Elf Ancestry', '2014')).toBe(true);
      expect(check('race', 'Tiefling of Asmodeus', '2014')).toBe(true);
      // 2024 lineages match under Fight Club comma forms too.
      expect(check('race', 'Elf, High', '2024', 'XPHB')).toBe(true);
      expect(check('race', 'Elf, Dark', '2024', 'XPHB')).toBe(true);
      expect(check('race', 'Gnome, Forest', '2024', 'XPHB')).toBe(true);
      expect(check('race', 'Tiefling, Abyssal', '2024', 'XPHB')).toBe(true);
    }
  });

  it('never drops genuine homebrew, UA, wrong-edition, or wrong-book subraces', () => {
    for (const check of [direct, fromKeys]) {
      expect(check('race', 'Elf, Obojima', '2014')).toBe(false);
      expect(check('race', 'Elf, Revenant', '2014')).toBe(false);
      expect(check('race', 'Elf (Obojima)', '2014')).toBe(false);
      expect(check('race', 'Elf, High (Obojima)', '2014')).toBe(false);
      // Abyssal Tiefling is only in 2024 XPHB, not 2014.
      expect(check('race', 'Tiefling, Abyssal', '2014')).toBe(false);
      // Hill Dwarf is in PHB, not XGE or 2024 XPHB.
      expect(check('race', 'Dwarf, Hill', '2014', 'XGE')).toBe(false);
      expect(check('race', 'Dwarf, Hill', '2024')).toBe(false);
    }
  });
});

describe('installedSpellId (officialChecks over officialKeys)', () => {
  const reg = normalizeDataset(
    new Map([
      [
        'spells/spells-phb.json',
        {
          spell: [
            { name: 'Fireball', source: 'PHB', level: 3 },
            { name: 'Green-Flame Blade', source: 'TCE', level: 0 },
          ],
        },
      ],
      ['spells/spells-xphb.json', { spell: [{ name: 'Fireball', source: 'XPHB', level: 3 }] }],
    ]),
  );
  const { installedSpellId, isInstalled } = officialChecks(officialKeys(reg));

  it('names the spell the installed check finds, by edition and by book', () => {
    expect(installedSpellId('Fireball', '2014')).toBe('fireball|phb');
    expect(installedSpellId('fireball', '2024')).toBe('fireball|xphb');
    expect(installedSpellId('Fireball', '2014', 'XPHB')).toBe('fireball|xphb');
  });

  it('finds a spelling the installed check finds within a book', () => {
    expect(isInstalled('spell', 'Greenflame Blade', '2014', 'TCE')).toBe(true);
    expect(installedSpellId('Greenflame Blade', '2014', 'TCE')).toBe('green-flame blade|tce');
  });

  it('names the first in the data where two answer to one key', () => {
    const twice = normalizeDataset(
      new Map([
        ['spells/spells-phb.json', { spell: [{ name: 'Fireball', source: 'PHB', level: 3 }] }],
        ['spells/spells-xge.json', { spell: [{ name: 'Fireball', source: 'XGE', level: 3 }] }],
      ]),
    );
    const id = officialChecks(officialKeys(twice)).installedSpellId;
    expect(id('Fireball', '2014')).toBe(
      `fireball|${String(twice.byType('spell')[0]?.source).toLowerCase()}`,
    );
  });

  it('names none where the installed check says no', () => {
    expect(isInstalled('spell', 'Ember Lance', '2014')).toBe(false);
    expect(installedSpellId('Ember Lance', '2014')).toBeUndefined();
    expect(installedSpellId('Fireball', '2014', 'TCE')).toBeUndefined();
  });
});
