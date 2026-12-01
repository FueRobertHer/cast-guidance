import { useLiveQuery } from 'dexie-react-hooks';
import { ALLOW_ALL, readSourcePolicy, type SourcePolicy } from '@/data5e/sourceFilter';

/**
 * Live source policy (see `data5e/sourceFilter.ts` for what it means). Here,
 * not beside the policy's pure functions, because `src/data5e` stays
 * React-free outside its hooks boundary.
 *
 * Reads as "allow all" until the first query resolves, so lists render
 * complete on mount and narrow a frame later rather than the reverse: an item
 * appearing is a much cheaper surprise than one vanishing mid-tap.
 */
export function useSourcePolicy(): SourcePolicy {
  return useLiveQuery(() => readSourcePolicy(), []) ?? ALLOW_ALL;
}
