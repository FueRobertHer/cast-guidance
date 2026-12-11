import { RULE_PACK_TYPE, RULE_SET_TYPE } from '@/engine/castGuidance';
import type { EngineContext } from '@/engine/types';
import { type AppTableRules, appTableRules } from '@/stores/tableRules';
import { type EntityRegistry, type EntityType, isEntityType } from './normalize';
import { registryViewFor, type ViewCharacter } from './registryView';

type Lookup = Pick<EngineContext, 'get' | 'byType' | 'isShelved'>;

const LOOKUPS = new WeakMap<EntityRegistry, Lookup>();
/** Each registry's engine contexts, by the table rules they carry. */
const CONTEXTS = new WeakMap<EntityRegistry, WeakMap<AppTableRules, EngineContext>>();

/**
 * The registry as the engine's lookups alone, one object per registry, for
 * what reads it outside a derive (an item's charges, `itemChargesOf`). What
 * the content scope hides comes along (`isShelved`), so the engine can tell
 * an entry outside the free rules from a missing one.
 */
export function entityLookup(registry: EntityRegistry): Lookup {
  const known = LOOKUPS.get(registry);
  if (known !== undefined) return known;
  const lookup: Lookup = {
    get: (type, name, source) => registry.get(type as EntityType, name, source),
    byType: (type) => registry.byType(type as EntityType),
    // A stand-in registry with no shelf (a test's) hides nothing.
    isShelved: (type, name, source) =>
      isEntityType(type) && registry.isShelved?.(type, name, source) === true,
  };
  LOOKUPS.set(registry, lookup);
  return lookup;
}

/**
 * The rule sources of a registry, or of none while it loads, with the app's
 * table rules: what `ruleSources` and `appRulesFor` read. A type that is not an
 * entity type, a rule pack or a rule set holds nothing, as the registry itself
 * reads it, so the guard changes no answer.
 */
export function ruleSourcesOf(
  registry: EntityRegistry | null,
  rules: AppTableRules,
): Pick<EngineContext, 'byType' | 'rules'> {
  return {
    byType: (type) =>
      registry !== null && (isEntityType(type) || type === RULE_PACK_TYPE || type === RULE_SET_TYPE)
        ? registry.byType(type)
        : [],
    rules,
  };
}

/**
 * Wrap the registry as the engine's minimal lookup surface, with the app's
 * table rules (Settings) as they are now, unless `rules` are given. The
 * registry's built-in rule sets come along (`byType(RULE_SET_TYPE)`). Given
 * the character it derives, the lookups are that character's view of the
 * registry (`registryViewFor`): the versions its collection switches pick.
 *
 * One object per view and rules, so a memo keyed on the context holds across
 * renders. Neither changes once made: a registry is built whole before it is
 * published and a view once per pick, and `appTableRules` gives a new object
 * only when a choice changes. The character is not a key: its view is worked
 * out on every call, so an edit to it is never missed.
 */
export function engineContextFor(
  registry: EntityRegistry,
  rules: AppTableRules = appTableRules(),
  character?: ViewCharacter,
): EngineContext {
  const view = registryViewFor(registry, character);
  const failed = view.ruleSetsFailed === true;
  let byRules = CONTEXTS.get(view);
  if (byRules === undefined) CONTEXTS.set(view, (byRules = new WeakMap()));
  const known = byRules.get(rules);
  // The flag is the one thing copied out of the registry, so it is read again.
  if (known !== undefined && (known.ruleSetsFailed === true) === failed) return known;
  const context: EngineContext = {
    ...entityLookup(view),
    rules,
    ...(failed ? { ruleSetsFailed: true } : {}),
  };
  byRules.set(rules, context);
  return context;
}
