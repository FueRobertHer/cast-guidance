/**
 * The content scope this device shows (`contentScope.ts`), as `db.settings`
 * keeps it. Each device chooses for itself, so a backup never carries it
 * (`TRANSIENT_SETTING_KEYS` in `db/backup.ts`): a restore never turns all game
 * data on. The registry reads it on every build (`registry.ts`), and the
 * screens through `stores/contentScope.ts`.
 */
import { db } from '@/db/db';
import type { ContentScope } from './contentScope';

/** Its `db.settings` key. */
export const CONTENT_SCOPE_KEY = 'contentScope';

export interface ContentScopeSetting {
  scope: ContentScope;
  /**
   * The player has yet to choose: set by an upgrade that found the game data
   * on the device before the free rules were the default.
   */
  pending?: true;
  /** When the player chose, as an ISO time. */
  chosenAt?: string;
}

/**
 * What a device that never chose reads: the free rules. A device that held the
 * game data before they were the default kept all of it until its player
 * answers (the version 7 upgrade in `db/db.ts`).
 */
export const DEFAULT_CONTENT_SCOPE: ContentScopeSetting = { scope: 'srd' };

/** The stored value read as a setting; missing or malformed reads as `DEFAULT_CONTENT_SCOPE`. */
export function parseContentScope(value: unknown): ContentScopeSetting {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return DEFAULT_CONTENT_SCOPE;
  }
  const { scope, pending, chosenAt } = value as Record<string, unknown>;
  if (scope !== 'srd' && scope !== 'full') return DEFAULT_CONTENT_SCOPE;
  return {
    scope,
    ...(pending === true ? { pending: true } : {}),
    ...(typeof chosenAt === 'string' ? { chosenAt } : {}),
  };
}

export async function readContentScope(): Promise<ContentScopeSetting> {
  return parseContentScope((await db.settings.get(CONTENT_SCOPE_KEY))?.value);
}

/** Store the scope the player chose, which answers a pending choice. */
export async function writeContentScope(scope: ContentScope, at = new Date()): Promise<void> {
  const value: ContentScopeSetting = { scope, chosenAt: at.toISOString() };
  await db.settings.put({ key: CONTENT_SCOPE_KEY, value });
}
