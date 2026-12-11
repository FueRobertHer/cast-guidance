/**
 * What the screens say about the game content this device shows: the free
 * rules or all game data (`data5e/contentScope.ts`). Here, in the UI kit, so
 * Settings, a locked sheet and every picker share one confirmation and one
 * line without a screen importing another.
 */
import { chooseContentScope, useContentScope } from '@/stores/contentScope';
import { Badge } from './Badge';
import { askConfirm } from './dialogs';

/** What turning on all game data asks first, wherever it is turned on. */
export const TURN_ON_ALL_GAME_DATA = {
  title: 'Turn on all game data?',
  detail:
    'This shows content from published books that is not free to share. Only turn it on for books you own. You can switch back any time; your characters keep everything.',
  confirmLabel: 'Turn on',
  cancelLabel: 'Not now',
} as const;

/**
 * Ask, then turn all game data on if the player agrees: true once it is on,
 * false if they said not now. A failure to store the choice is thrown, for
 * the caller to say.
 */
export async function turnOnAllGameData(): Promise<boolean> {
  if (!(await askConfirm(TURN_ON_ALL_GAME_DATA))) return false;
  await chooseContentScope('full');
  return true;
}

/** Whether this device shows only the free rules; false until the setting is read. */
export function useFreeRulesOnly(): boolean {
  return useContentScope()?.scope === 'srd';
}

/** The line a picker or the library shows while only the free rules are. */
export const FREE_RULES_NOTE = 'Showing the free rules. More in Settings, Game content.';

/**
 * {@link FREE_RULES_NOTE}, over a picker's list or the library's, and nothing
 * under all game data: one line, so a player who misses a book's entry knows
 * where it went.
 */
export function FreeRulesNote({ className = '' }: { className?: string }) {
  if (!useFreeRulesOnly()) return null;
  return <p className={`text-caption text-ink-muted ${className}`}>{FREE_RULES_NOTE}</p>;
}

/** What a row says of a spell or an item the free rules leave out. */
export const NOT_IN_FREE_RULES = 'Not in the free rules';

/**
 * The tag on a spell's or an item's row whose entry the free rules leave out:
 * the row keeps the name it was saved under and gives nothing until all game
 * data is on, and this says why rather than calling it missing.
 */
export function NotInFreeRulesTag() {
  return (
    <Badge tone="outline" className="shrink-0">
      {NOT_IN_FREE_RULES}
    </Badge>
  );
}
