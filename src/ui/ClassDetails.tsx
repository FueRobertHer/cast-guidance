import { classProficienciesPlain } from '@/data5e/classProficiencies';
import type { Entity } from '@/data5e/copyMod';
import { plainEntryText } from '@/data5e/entries/plainText';

/**
 * What a class gives at the start and as it levels, for a player choosing one
 * (review item 5): its proficiencies (worded as the Library's class page
 * words them, `data5e/classProficiencies.ts`) and its features by level.
 */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const lower = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : '');

/** A class feature's identity, as its ref and its own entry both give it. */
const featureKey = (name: unknown, className: unknown, level: unknown, source: unknown) =>
  [lower(name), lower(className), String(level), lower(source)].join('|');

/**
 * A class's features, grouped by the level they arrive at, in order.
 * `features` is the data's class features: an optional one (Tasha's on a 2014
 * class, a variant on a 2024 one), there only when the table turns that rule
 * on, is the one its entry marks so, as the engine reads it. Without them, a
 * feature from a book other than the class's is taken as optional, which is
 * how the official data has it.
 */
export function classFeaturesByLevel(
  entity: Entity,
  features?: readonly Entity[],
): Array<{ level: number; names: string[] }> {
  const list = Array.isArray(entity.classFeatures) ? entity.classFeatures : [];
  const variants =
    features === undefined
      ? undefined
      : new Set(
          features
            .filter((f) => f.isClassFeatureVariant === true)
            .map((f) => featureKey(f.name, f.className, f.level, f.source)),
        );
  const byLevel = new Map<number, string[]>();
  for (const f of list) {
    const ref = typeof f === 'string' ? f : isRecord(f) ? f.classFeature : undefined;
    if (typeof ref !== 'string') continue;
    // "Name|Class|ClassSource|Level|Source", the source left out when it is the class's.
    const [name, className, , levelText, source] = ref.split('|');
    const level = levelText === undefined || levelText === '' ? Number.NaN : Number(levelText);
    if (name === undefined || name === '' || !Number.isInteger(level)) continue;
    const subclass = isRecord(f) && f.gainSubclassFeature === true;
    const ownSource = source !== undefined && source !== '' ? source : entity.source;
    const optional =
      variants !== undefined
        ? variants.has(featureKey(name, className, level, ownSource))
        : lower(ownSource) !== lower(entity.source);
    const shown = `${plainEntryText(name)}${subclass ? ' (subclass)' : optional ? ' (optional)' : ''}`;
    byLevel.set(level, [...(byLevel.get(level) ?? []), shown]);
  }
  return [...byLevel.entries()]
    .sort(([a], [b]) => a - b)
    .map(([level, names]) => ({ level, names }));
}

/** Proficiencies, then features by level, as the class info sheet lists them. */
export function ClassDetails({
  entity,
  features,
}: {
  entity: Entity;
  /** The data's class features, to tell the optional ones; see `classFeaturesByLevel`. */
  features?: readonly Entity[];
}) {
  const profs = classProficienciesPlain(entity);
  const levels = classFeaturesByLevel(entity, features);
  if (profs.length === 0 && levels.length === 0) return null;
  return (
    <div className="mb-3 flex flex-col gap-3 text-caption">
      {profs.length > 0 && (
        <section className="flex flex-col gap-0.5">
          <h3 className="text-label text-ink">Proficiencies</h3>
          {profs.map(([label, value]) => (
            <div key={label} className="text-ink-muted">
              <span className="font-semibold text-ink">{label}:</span> {value}
            </div>
          ))}
        </section>
      )}
      {levels.length > 0 && (
        <section className="flex flex-col gap-0.5">
          <h3 className="text-label text-ink">Features by level</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            {levels.map(({ level, names }) => (
              <div key={level} className="contents">
                <dt className="font-semibold text-ink tabular-nums">{level}</dt>
                <dd className="text-ink-muted">{names.join(', ')}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
