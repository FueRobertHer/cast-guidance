import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import { attunementWords, isCounted, itemCaption } from './itemCaption';

const item = (fields: Record<string, unknown>) =>
  ({ name: 'Thing', source: 'TST', ...fields }) as unknown as Entity;
const caption = (fields: Record<string, unknown>, qty = 1) => itemCaption(item(fields), { qty });

describe('itemCaption', () => {
  it("says a weapon's dice, armor's AC and a shield's bonus, with the weight", () => {
    const sword = { type: 'M', weaponCategory: 'martial', dmg1: '1d8', dmgType: 'S', weight: 3 };
    expect(caption(sword)).toBe('1d8 slashing · 3 lb');
    expect(caption({ type: 'HA', ac: 16, weight: 55 })).toBe('AC 16 · 55 lb');
    expect(caption({ type: 'S', ac: 2, weight: 6 })).toBe('+2 AC · 6 lb');
  });

  it("counts a magic bonus to AC once the item's magic works", () => {
    expect(caption({ type: 'S|XPHB', ac: 2, bonusAc: '+1' })).toBe('+3 AC');
    const plate = item({ type: 'HA|XPHB', ac: 18, bonusAc: '+1', reqAttune: true });
    expect(itemCaption(plate, { qty: 1 })).toBe('AC 18');
    expect(itemCaption(plate, { qty: 1, attuned: true })).toBe('AC 19');
  });

  it('says what a magic item is, by its type or else its rarity', () => {
    expect(caption({ type: 'WD', rarity: 'uncommon', weight: 1 })).toBe('Wand · 1 lb');
    expect(caption({ wondrous: true, rarity: 'uncommon' })).toBe('Uncommon');
    // Neither says how rare it is.
    expect(caption({ rarity: 'varies' })).toBe('');
    expect(caption({ type: 'RD', rarity: 'unknown (magic)' })).toBe('Rod');
  });

  it('gives mundane gear its weight alone, for each one of several', () => {
    expect(caption({ type: 'G', rarity: 'none', weight: 7 })).toBe('7 lb');
    expect(caption({ type: 'G', rarity: 'none', weight: 2 }, 7)).toBe('2 lb each');
    expect(caption({ type: 'G', rarity: 'none' })).toBe('');
    // Ammunition is lighter than a tenth of a pound.
    expect(caption({ type: 'A', weight: 0.02 }, 50)).toBe('0.02 lb each');
    expect(caption({ type: 'A', weight: 0.075 }, 20)).toBe('0.075 lb each');
  });

  it('puts the charges left first', () => {
    const wand = item({ type: 'WD', rarity: 'uncommon', weight: 1 });
    expect(itemCaption(wand, { qty: 1, charges: { left: 5, max: 7 } })).toBe(
      '5 of 7 charges · Wand · 1 lb',
    );
  });

  it('says nothing of an item no file holds', () => {
    expect(itemCaption(undefined, { qty: 3 })).toBe('');
  });
});

describe('isCounted', () => {
  it('counts what play spends one by one, and nothing else', () => {
    for (const type of ['P', 'A', 'SC', 'FD', 'P|XDMG'])
      expect(isCounted(item({ type }))).toBe(true);
    for (const type of ['G', 'M', 'WD']) expect(isCounted(item({ type }))).toBe(false);
    expect(isCounted(item({ type: 'AF', weaponCategory: 'martial' }))).toBe(false);
    expect(isCounted(undefined)).toBe(false);
  });
});

describe('attunementWords', () => {
  it('speaks only for an item that is attuned or asks to be', () => {
    expect(attunementWords(item({ reqAttune: true }), true)).toBe('attuned');
    expect(attunementWords(item({ reqAttune: 'by a wizard' }), false)).toBe('not attuned');
    expect(attunementWords(item({}), false)).toBeUndefined();
    // An item no file holds may still be attuned, and says so.
    expect(attunementWords(undefined, true)).toBe('attuned');
    expect(attunementWords(undefined, false)).toBeUndefined();
  });
});
