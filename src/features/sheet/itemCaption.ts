import type { Entity } from '@/data5e/copyMod';
import { itemDamage, itemTypeName } from '@/data5e/fmt';
import {
  isArmor,
  isShield,
  isWeapon,
  itemTypeCode,
  magicWorks,
  needsAttunement,
  parseBonus,
} from '@/engine/effects/item';

/** Kinds a character carries by the count and spends one at a time. */
const COUNTED_TYPES = new Set(['P', 'A', 'AF', 'SC', 'FD']);

/**
 * Whether an item's row shows its count to step: potions, ammunition, scrolls
 * and food, which play spends one by one. Anything else shows it once there is
 * more than one.
 */
export function isCounted(e: Entity | undefined): boolean {
  const type = e === undefined ? undefined : itemTypeCode(e);
  // A firearm shares ammunition's code in some printings, and is one thing.
  return type !== undefined && COUNTED_TYPES.has(type) && e?.weaponCategory === undefined;
}

/** A total's weight, to a tenth. */
export const formatWeight = (lb: number): string => `${Math.round(lb * 10) / 10} lb`;

/** One item's own weight, as the data has it: ammunition weighs hundredths of a pound. */
const itemWeight = (lb: number): string => `${String(Number(lb.toFixed(3)))} lb`;

/** Rarities that say an item is magic, but not how rare: no word for a caption. */
const VAGUE_RARITIES = new Set(['varies', 'unknown (magic)']);

/**
 * What kind of thing it is, in the words that matter at the table: its dice, its
 * AC, or its type. The AC counts a magic bonus where the engine does
 * (`calcAc`): not on an item that asks for attunement until it has it.
 */
function kindOf(e: Entity, attuned: boolean): string | undefined {
  if (isWeapon(e)) return itemDamage(e) ?? itemTypeName(e.type);
  const bonus = magicWorks(e, attuned) ? parseBonus(e.bonusAc) : 0;
  if (isShield(e)) return `+${String((typeof e.ac === 'number' ? e.ac : 2) + bonus)} AC`;
  if (isArmor(e)) {
    return typeof e.ac === 'number' ? `AC ${String(e.ac + bonus)}` : itemTypeName(e.type);
  }
  const rarity = typeof e.rarity === 'string' ? e.rarity : 'none';
  // Mundane gear is its name and its weight: "Adventuring gear" says nothing more.
  if (rarity === 'none' || rarity === 'unknown') return undefined;
  const type = itemTypeName(e.type);
  if (type !== undefined || VAGUE_RARITIES.has(rarity)) return type;
  return `${rarity.charAt(0).toUpperCase()}${rarity.slice(1)}`;
}

/**
 * An Items row's caption: the charges it holds, what it is, and its weight,
 * each only where the data says. Attunement is the row's own mark, not here.
 */
export function itemCaption(
  e: Entity | undefined,
  {
    qty,
    attuned = false,
    charges,
  }: {
    qty: number;
    attuned?: boolean;
    charges?: { left: number; max: number } | undefined;
  },
): string {
  const weight = typeof e?.weight === 'number' && e.weight > 0 ? e.weight : undefined;
  return [
    charges === undefined ? undefined : `${String(charges.left)} of ${String(charges.max)} charges`,
    e === undefined ? undefined : kindOf(e, attuned),
    weight === undefined ? undefined : `${itemWeight(weight)}${qty > 1 ? ' each' : ''}`,
  ]
    .filter((s) => s !== undefined)
    .join(' · ');
}

/** What an item that asks for attunement has: "attuned", "not attuned", or nothing to say. */
export function attunementWords(e: Entity | undefined, attuned: boolean): string | undefined {
  if (attuned) return 'attuned';
  return e !== undefined && needsAttunement(e) ? 'not attuned' : undefined;
}
