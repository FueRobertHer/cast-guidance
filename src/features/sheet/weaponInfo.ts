import type { EntityRegistry } from '@/data5e/normalize';
import { pickForVersion, type RulesVersion } from '@/data5e/rulesVersion';
import type { DamageRider } from '@/engine/types';

/** Plain-English weapon property meanings, keyed by the lowercase display name. */
const PROPERTY_GLOSSARY: Record<string, string> = {
  ammunition: 'Needs ammo to fire; you draw one piece as part of the attack.',
  finesse: 'Use STR or DEX for attack and damage, whichever is higher.',
  heavy: 'Small creatures have disadvantage on attacks with it.',
  light: 'Ideal for two-weapon fighting (bonus-action off-hand attack).',
  loading: 'Only one shot per action, bonus action, or reaction.',
  reach: 'Adds 5 ft to your reach for attacks and opportunity attacks.',
  thrown: 'Can be thrown to make a ranged attack using the same ability.',
  'two-handed': 'Requires both hands to attack with.',
  versatile: 'One- or two-handed; two-handed uses the larger damage die.',
  special: 'Has unusual rules. See the weapon description.',
  reload: 'Must be reloaded after a number of shots.',
  'burst fire': 'Can spray a 10-ft cube; targets make a DEX save.',
};

/**
 * Synthetic "entries" for a weapon attack: the item's own prose (magic weapons)
 * followed by a plain-English gloss of each property, so a new player can tap a
 * weapon and learn what "finesse, thrown" actually means.
 */
export function weaponInfoEntries(
  registry: EntityRegistry | null,
  name: string,
  properties: readonly string[],
  version?: RulesVersion,
): unknown[] | undefined {
  const byName = (type: 'item' | 'baseitem') => {
    if (registry === null) return undefined;
    const cands = registry
      .byType(type)
      .filter((e) => String(e.name).toLowerCase() === name.toLowerCase());
    return version !== undefined ? pickForVersion(cands, version) : cands[0];
  };
  const item = byName('item') ?? byName('baseitem');
  const itemEntries = Array.isArray(item?.entries) ? item.entries : [];
  const propEntries = properties
    .map((p) => {
      const gloss = PROPERTY_GLOSSARY[p.toLowerCase()];
      return gloss !== undefined ? `${titleCase(p)}: ${gloss}` : undefined;
    })
    .filter((s): s is string => s !== undefined);
  const entries = [...itemEntries, ...propEntries];
  return entries.length > 0 ? entries : undefined;
}

/**
 * Roll-log label for one damage component, e.g. `Flame Sword fire damage`. The
 * type belongs in the label because a rider's chip has room for `+1d4` and
 * nothing more, and the log is where the player reads back what the 3 was.
 */
export function damageLabel(weapon: string, damageType?: string): string {
  return `${weapon} ${damageType !== undefined ? `${damageType} ` : ''}damage`;
}

/** `+1d4 fire`: how a damage rider reads beside the weapon it rides on. */
export function riderLabel(r: DamageRider): string {
  return `+${r.dice}${r.damageType !== undefined ? ` ${r.damageType}` : ''}`;
}

/**
 * The muted line under a weapon's name. Riders lead, because a second damage
 * type changes how you resolve the hit, while "finesse, light" only changes how
 * you got there. A versatile weapon names its two-handed die there
 * ("versatile (1d10)"), since the prompts pick the grip rather than a chip.
 */
export function attackSubtitle(a: {
  extraDamage: readonly DamageRider[];
  properties: readonly string[];
  range?: string | undefined;
  versatileDice?: { twoHanded: string } | undefined;
}): string {
  const twoHanded = a.versatileDice?.twoHanded;
  const versatile = twoHanded === undefined ? undefined : `versatile (${twoHanded})`;
  const named = a.properties.map((p) =>
    versatile !== undefined && p.toLowerCase() === 'versatile' ? versatile : p,
  );
  const properties =
    versatile === undefined || named.includes(versatile) ? named : [...named, versatile];
  return [a.extraDamage.map(riderLabel).join(' '), properties.join(', '), a.range ?? '']
    .filter((s) => s !== '')
    .join(' · ');
}

function titleCase(s: string): string {
  return s.replace(/(^|\s|-)\w/g, (c) => c.toUpperCase());
}
