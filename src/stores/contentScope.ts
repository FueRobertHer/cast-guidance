import { useLiveQuery } from 'dexie-react-hooks';
import type { ContentScope } from '@/data5e/contentScope';
import {
  type ContentScopeSetting,
  readContentScope,
  writeContentScope,
} from '@/data5e/contentScopeSetting';
import { markDataChanged } from '@/data5e/landing';

/**
 * The content scope this device shows, for the screens: the free rules or all
 * game data (`data5e/contentScope.ts`). Here, not beside the setting, because
 * `src/data5e` stays React-free outside its hooks boundary. Undefined until
 * the first read answers, and when the setting cannot be read at all.
 */
export function useContentScope(): ContentScopeSetting | undefined {
  return useLiveQuery(() => readContentScope().catch(() => undefined), []);
}

/**
 * Store the scope the player chose, then have every page that reads the
 * registry read it again, as a release installed does. Nothing is downloaded
 * and the registry needs no telling: the scope is part of its signature
 * (`computeRegistrySignature`), so that read builds the registry the scope
 * shows, and the search index, keyed by the signature, follows.
 */
export async function chooseContentScope(scope: ContentScope): Promise<void> {
  await writeContentScope(scope);
  markDataChanged();
}
