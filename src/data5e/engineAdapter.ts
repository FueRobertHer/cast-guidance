import type { EngineContext } from '@/engine/types';
import { type AppTableRules, appTableRules } from '@/stores/tableRules';
import type { EntityRegistry, EntityType } from './normalize';
import { registryViewFor, type ViewCharacter } from './registryView';

const LOOKUPS = new WeakMap<EntityRegistry, Pick<EngineContext, 'get' | 'byType'>>();
/** Each registry's engine contexts, by the table rules they carry. */
const CONTEXTS = new WeakMap<EntityRegistry, WeakMap<AppTableRules, EngineContext>>();

/**
 * The registry as the engine's lookups alone, one object per registry, for
 * what reads it outside a derive (an item's charges, `itemChargesOf`).
 */
export function entityLookup(registry: EntityRegistry): Pick<EngineContext, 'get' | 'byType'> {
  const known = LOOKUPS.get(registry);
  if (known !== undefined) return known;
  const lookup: Pick<EngineContext, 'get' | 'byType'> = {
    get: (type, name, source) => registry.get(type as EntityType, name, source),
    byType: (type) => registry.byType(type as EntityType),
  };
  LOOKUPS.set(registry, lookup);
  return lookup;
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
