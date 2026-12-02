import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_SOURCE_POLICY, readSourcePolicy, type SourcePolicy } from '@/data5e/sourceFilter';

/**
 * Live source policy (see `data5e/sourceFilter.ts` for what it means). Here,
 * not beside the policy's pure functions, because `src/data5e` stays
 * React-free outside its hooks boundary.
 *
 * Reads as {@link DEFAULT_SOURCE_POLICY} until the first query resolves,
 * matching what fresh installs resolve to so default-hidden books do not flash
 * into view and vanish a frame later.
 */
export function useSourcePolicy(): SourcePolicy {
  return useLiveQuery(() => readSourcePolicy(), []) ?? DEFAULT_SOURCE_POLICY;
}
