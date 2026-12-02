import { describe, expect, it } from 'vitest';
import type { DataEntity, EquipmentEntry } from '@/engine/types';
import {
  bundleGoldCp,
  bundleToEquipment,
  coinLabel,
  itemsForEquipmentType,
  mergeEquipmentEntries,
  parseGoldAlternative,
  parseStartingEquipment,
  rollGoldAlternative,
} from './startingEquipment';

// A 2024-style class: option A is gear (+ a little gold), option B is "gold instead".
const classEntity = {
  startingEquipment: {
    defaultData: [
      {
        a: [{ item: 'longsword|phb' }, { value: 1000 }],
        b: [{ value: 15000 }],
      },
    ],
  },
} as unknown as DataEntity;

describe('startingEquipment — gold alternative', () => {
  const bundles = parseStartingEquipment(classEntity)[0] ?? [];
  const goldBundle = bundles.find((b) => b.label.includes('150 gp'));
  const gearBundle = bundles.find((b) => /longsword/i.test(b.label));

  it('parses gold entries as copper values', () => {
    expect(bundleGoldCp(goldBundle ?? { key: '', label: '', items: [] })).toBe(15000);
    expect(bundleGoldCp(gearBundle ?? { key: '', label: '', items: [] })).toBe(1000);
  });

  it('turns gold entries into currency, not equipment items', () => {
    // Gold-only bundle yields no equipment (it's spendable currency).
    expect(bundleToEquipment(goldBundle ?? { key: '', label: '', items: [] })).toHaveLength(0);
    // Gear bundle keeps the weapon but drops the +10 gp entry.
    expect(bundleToEquipment(gearBundle ?? { key: '', label: '', items: [] })).toHaveLength(1);
  });
});

describe('itemsForEquipmentType', () => {
  // items-base.json lists the PHB printing of each weapon before the XPHB one,
  // and only the XPHB one carries a mastery.
  const baseitems: DataEntity[] = [
    { name: 'Longsword', source: 'PHB', weaponCategory: 'martial', type: 'M' },
    {
      name: 'Longsword',
      source: 'XPHB',
      weaponCategory: 'martial',
      type: 'M|XPHB',
      mastery: ['Sap|XPHB'],
    },
    { name: 'Whip', source: 'PHB', weaponCategory: 'martial', type: 'M' },
    { name: 'Laser Rifle', source: 'DMG', weaponCategory: 'martial', type: 'R' },
  ];
  const uids = (list: DataEntity[]) => list.map((e) => `${String(e.name)}|${String(e.source)}`);

  it("offers each weapon in the printing for the character's rules", () => {
    expect(uids(itemsForEquipmentType('weaponMartial', baseitems, [], '2024'))).toEqual([
      'Longsword|XPHB',
      // Printed only in the 2014 book, so that one.
      'Whip|PHB',
    ]);
    expect(uids(itemsForEquipmentType('weaponMartial', baseitems, [], '2014'))).toEqual([
      'Longsword|PHB',
      'Whip|PHB',
    ]);
  });
});

describe('itemsForEquipmentType, a slot of several types', () => {
  const items: DataEntity[] = [
    { name: 'Lute', source: 'XPHB', type: 'INS|XPHB' },
    { name: "Smith's Tools", source: 'XPHB', type: 'AT|XPHB' },
    { name: 'Dice Set', source: 'XPHB', type: 'GS|XPHB' },
  ];
  const names = (list: DataEntity[]) => list.map((e) => String(e.name));

  it('offers an item of any of them, and nothing for types it does not know', () => {
    expect(
      names(itemsForEquipmentType('instrumentMusical|toolArtisan', [], items, '2024')),
    ).toEqual(['Lute', "Smith's Tools"]);
    expect(itemsForEquipmentType('vehicleLand|vehicleWater', [], items, '2024')).toEqual([]);
  });
});

// The 2014 Acolyte as printed: a background's kit is the list of groups itself.
const acolyte = {
  startingEquipment: [
    {
      _: [
        {
          item: 'holy symbol|phb',
          displayName: 'holy symbol (a gift to you when you entered the priesthood)',
        },
        { special: 'sticks of incense', quantity: 5 },
        'common clothes|phb',
        { item: 'pouch|phb', containsValue: 1500 },
      ],
    },
    { a: [{ item: 'book|phb', displayName: 'prayer book' }], b: [{ special: 'prayer wheel' }] },
  ],
} as unknown as DataEntity;

describe('startingEquipment of a background', () => {
  const groups = parseStartingEquipment(acolyte);
  const [kit, book] = groups;

  it('reads the list of groups, in the words the background uses', () => {
    expect(groups.map((g) => g.map((b) => b.label))).toEqual([
      [
        'holy symbol (a gift to you when you entered the priesthood), sticks of incense ×5, common clothes, pouch with 15 gp',
      ],
      ['(A) prayer book', '(B) prayer wheel'],
    ]);
  });

  it('gives the pouch and the coins in it', () => {
    const bundle = kit?.[0] ?? { key: '', label: '', items: [] };
    expect(bundleGoldCp(bundle)).toBe(1500);
    const gear = bundleToEquipment(bundle);
    expect(gear.map((g) => g.ref?.name ?? g.custom?.name)).toEqual([
      'holy symbol',
      'sticks of incense',
      'common clothes',
      'pouch',
    ]);
    expect(gear[1]?.qty).toBe(5);
  });

  it('keeps the item a display name stands for', () => {
    const prayerBook = bundleToEquipment(book?.[0] ?? { key: '', label: '', items: [] });
    expect(prayerBook.map((g) => g.ref)).toEqual([{ name: 'book', source: 'phb' }]);
  });

  it('says what a keepsake is worth, and coins short of a gold piece as they are', () => {
    const traveler = parseStartingEquipment({
      startingEquipment: [
        {
          _: [
            { special: 'small piece of jewelry', worthValue: 1000 },
            { value: 10 },
            { value: 1550 },
          ],
        },
      ],
    } as unknown as DataEntity)[0]?.[0];
    expect(traveler?.label).toBe('small piece of jewelry worth 10 gp, 1 sp, 15 gp 5 sp');
  });

  it('reads a slot of several types, as the 2024 Monk’s kit has', () => {
    const monk = parseStartingEquipment({
      startingEquipment: {
        defaultData: [{ A: [{ equipmentTypes: ['instrumentMusical', 'toolArtisan'] }] }],
      },
    } as unknown as DataEntity)[0]?.[0];
    expect(monk?.label).toBe("(A) a musical instrument or artisan's tools");
    expect(monk?.items[0]?.equipmentType).toBe('instrumentMusical|toolArtisan');
  });
});

describe('itemsForEquipmentType, a spellcasting focus', () => {
  const baseitems: DataEntity[] = [
    { name: 'Orb', source: 'PHB', type: 'SCF', scfType: 'arcane' },
    {
      name: 'Wooden Staff',
      source: 'PHB',
      type: 'SCF',
      scfType: 'druid',
      weaponCategory: 'simple',
    },
  ];
  const items: DataEntity[] = [
    { name: 'Amulet', source: 'PHB', type: 'SCF', scfType: 'holy' },
    { name: 'Sprig of Mistletoe', source: 'PHB', type: 'SCF', scfType: 'druid' },
  ];
  const names = (type: string) =>
    itemsForEquipmentType(type, baseitems, items, '2014').map((e) => String(e.name));

  it('offers the foci of its kind, from the weapons and the gear alike', () => {
    expect(names('focusSpellcastingArcane')).toEqual(['Orb']);
    expect(names('focusSpellcastingDruidic')).toEqual(['Wooden Staff', 'Sprig of Mistletoe']);
    expect(names('focusSpellcastingHoly')).toEqual(['Amulet']);
  });

  it('names the slot for what it is', () => {
    const cleric = parseStartingEquipment({
      startingEquipment: {
        defaultData: [{ _: [{ item: 'shield|phb' }, { equipmentType: 'focusSpellcastingHoly' }] }],
      },
    } as unknown as DataEntity)[0]?.[0];
    expect(cleric?.label).toBe('shield, a holy symbol');
  });
});

describe('coinLabel', () => {
  it('says copper as the coins it makes, and none as no gold', () => {
    expect(coinLabel(1557)).toBe('15 gp 5 sp 7 cp');
    expect(coinLabel(7)).toBe('7 cp');
    expect(coinLabel(0)).toBe('0 gp');
  });
});

describe('startingEquipment, what the background says of its gear', () => {
  const kit = (entries: unknown[]) =>
    parseStartingEquipment({
      startingEquipment: [{ _: entries }],
    } as unknown as DataEntity)[0]?.[0] ?? {
      key: '',
      label: '',
      items: [],
    };

  it('gives the coins in a purse that names no item, as the 2014 Noble has', () => {
    const noble = kit([{ special: 'purse', containsValue: 2500 }]);
    expect(noble.label).toBe('purse with 25 gp');
    expect(bundleGoldCp(noble)).toBe(2500);
    expect(bundleToEquipment(noble).map((g) => g.custom?.name)).toEqual(['purse']);
  });

  it('names a slot in its own words', () => {
    const slot = kit([{ equipmentType: 'setGaming', displayName: 'Gaming Set (same as above)' }]);
    expect(slot.label).toBe('Gaming Set (same as above)');
    expect(slot.items[0]?.equipmentType).toBe('setGaming');
  });

  it('counts once a name that says its own count', () => {
    const rations = kit([
      { item: 'rations|xphb', quantity: 3, displayName: "Rations (3 days' worth)" },
      { item: 'torch|xphb', quantity: 5, displayName: 'Torches' },
    ]);
    expect(rations.label).toBe("Rations (3 days' worth), Torches ×5");
    expect(rations.items.map((i) => i.quantity)).toEqual([3, 5]);
  });

  it('resolves a special Spellbook entry to its canonical PHB compendium ref for 2024 and 2014', () => {
    const wizard2024 = parseStartingEquipment({
      source: 'XPHB',
      startingEquipment: { defaultData: [{ a: [{ special: 'Spellbook' }] }] },
    } as unknown as DataEntity)[0]?.[0];
    expect(wizard2024?.items[0]?.uid).toBe('spellbook|phb');
    expect(bundleToEquipment(wizard2024 ?? { key: '', label: '', items: [] })).toEqual([
      expect.objectContaining({
        ref: { name: 'spellbook', source: 'phb' },
        qty: 1,
      }),
    ]);

    const sourceless = kit([{ special: 'Spellbook' }]);
    expect(bundleToEquipment(sourceless).map((g) => g.ref)).toEqual([
      { name: 'spellbook', source: 'phb' },
    ]);
  });
});

describe('mergeEquipmentEntries', () => {
  const refEntry = (
    id: string,
    name: string,
    source: string,
    qty = 1,
    over: Partial<EquipmentEntry> = {},
  ): EquipmentEntry => ({
    id,
    ref: { name, source },
    qty,
    equipped: false,
    attuned: false,
    ...over,
  });

  it('merges identical ref items by summing qty and keeps order without mutating inputs', () => {
    const input: EquipmentEntry[] = [
      refEntry('a', 'quarterstaff', 'xphb', 1),
      refEntry('b', 'robe', 'xphb', 1),
      refEntry('c', 'Quarterstaff', 'XPHB', 1),
      refEntry('d', 'Robe', 'xphb', 2),
      { id: 'e', custom: { name: 'Keepsake' }, qty: 1, equipped: false, attuned: false },
    ];
    const snapshot = structuredClone(input);

    const merged = mergeEquipmentEntries(input);

    expect(input).toEqual(snapshot);
    expect(merged).toEqual([
      refEntry('a', 'quarterstaff', 'xphb', 2),
      refEntry('b', 'robe', 'xphb', 3),
      { id: 'e', custom: { name: 'Keepsake' }, qty: 1, equipped: false, attuned: false },
    ]);
  });

  it('keeps entries with different equipped, attuned, source, or custom states apart', () => {
    const input: EquipmentEntry[] = [
      refEntry('a', 'dagger', 'xphb', 1, { equipped: true }),
      refEntry('b', 'dagger', 'xphb', 1, { equipped: false }),
      refEntry('c', 'dagger', 'phb', 1, { equipped: true }),
      refEntry('d', 'ring', 'dmg', 1, { attuned: true }),
      refEntry('e', 'ring', 'dmg', 1, { attuned: false }),
    ];

    expect(mergeEquipmentEntries(input)).toHaveLength(5);
  });
});

describe('parseGoldAlternative & rollGoldAlternative (2014 starting wealth)', () => {
  const withAlt = (goldAlternative: string) =>
    ({ startingEquipment: { goldAlternative } }) as unknown as DataEntity;

  it('parses standard 2014 dice × multiplier formulas with expected averages', () => {
    expect(parseGoldAlternative(withAlt('{@dice 4d4} × 10 gp'))).toEqual({
      label: '4d4 × 10 gp',
      diceCount: 4,
      diceFaces: 4,
      multiplier: 10,
      averageGp: 100,
    });
    expect(parseGoldAlternative(withAlt('{@dice 5d4 × 10} gp'))).toEqual({
      label: '5d4 × 10 gp',
      diceCount: 5,
      diceFaces: 4,
      multiplier: 10,
      averageGp: 125,
    });
    expect(parseGoldAlternative(withAlt('{@dice 4d4×10|4d4 × 10} gp'))).toEqual({
      label: '4d4 × 10 gp',
      diceCount: 4,
      diceFaces: 4,
      multiplier: 10,
      averageGp: 100,
    });
  });

  it('parses Monk-style formulas without a multiplier, rounding down average gp', () => {
    expect(parseGoldAlternative(withAlt('{@dice 5d4} gp'))).toEqual({
      label: '5d4 gp',
      diceCount: 5,
      diceFaces: 4,
      multiplier: 1,
      averageGp: 12,
    });
  });

  it('returns undefined when a class has no goldAlternative (e.g. 2024 classes)', () => {
    expect(parseGoldAlternative(classEntity)).toBeUndefined();
    expect(parseGoldAlternative(undefined)).toBeUndefined();
  });

  it('rolls diceCount dice and multiplies by multiplier', () => {
    const alt = parseGoldAlternative(withAlt('{@dice 4d4} × 10 gp'));
    expect(alt).toBeDefined();
    if (alt === undefined) return;
    // rng returning 0.5 -> floor(0.5 * 4) + 1 = 3 on each die -> 4 * 3 * 10 = 120 gp.
    expect(rollGoldAlternative(alt, () => 0.5)).toBe(120);
    // rng returning 0 -> 1 on each die -> 40 gp; 0.99 -> 4 on each die -> 160 gp.
    expect(rollGoldAlternative(alt, () => 0)).toBe(40);
    expect(rollGoldAlternative(alt, () => 0.99)).toBe(160);
  });
});
