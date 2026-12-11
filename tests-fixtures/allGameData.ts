/**
 * For a test that seeds game data with no SRD flag (a synthetic world, or a
 * release cut down to what the test is about): store all game data as this
 * device's choice, as a player who turned it on, so the registry shows what
 * the test seeded. The free rules are the default (`DEFAULT_CONTENT_SCOPE`),
 * which hides every entry no flag marks, and have tests of their own.
 */
import { CONTENT_SCOPE_KEY } from '@/data5e/contentScopeSetting';
import { db } from '@/db/db';

export async function showAllGameData(): Promise<void> {
  await db.settings.put({ key: CONTENT_SCOPE_KEY, value: { scope: 'full' } });
}
