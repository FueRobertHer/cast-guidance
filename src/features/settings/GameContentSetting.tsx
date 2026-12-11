import { useId, useState } from 'react';
import type { ContentScope } from '@/data5e/contentScope';
import { DEFAULT_CONTENT_SCOPE } from '@/data5e/contentScopeSetting';
import { storageErrorText } from '@/lib/storageErrors';
import { chooseContentScope, useContentScope } from '@/stores/contentScope';
import { askConfirm } from '@/ui/dialogs';
import { SegmentedControl } from '@/ui/SegmentedControl';

/** What the two choices mean, under them. */
export const GAME_CONTENT_TEXT =
  'The free rules are the parts of the game its publisher lets anyone share. All game data adds everything else in the download, from many published books.';

/** What turning on all game data asks first. */
export const TURN_ON_ALL_GAME_DATA = {
  title: 'Turn on all game data?',
  detail:
    'This shows content from published books that is not free to share. Only turn it on for books you own. You can switch back any time; your characters keep everything.',
  confirmLabel: 'Turn on',
  cancelLabel: 'Not now',
} as const;

const OPTIONS = [
  { value: 'srd', label: 'Free rules' },
  { value: 'full', label: 'All game data' },
] as const satisfies ReadonlyArray<{ value: ContentScope; label: string }>;

/**
 * "Game content", in Settings' game data section: the free rules, or all game
 * data. Turning all game data on asks first, since it shows content that is
 * not free to share; going back to the free rules does not. Either way the
 * download stays as it is: only what the app shows changes.
 */
export function GameContentSetting() {
  const descId = useId();
  const stored = useContentScope();
  const [failed, setFailed] = useState<string>();
  const scope = (stored ?? DEFAULT_CONTENT_SCOPE).scope;

  const choose = async (next: ContentScope) => {
    if (next === scope) return;
    if (next === 'full' && !(await askConfirm(TURN_ON_ALL_GAME_DATA))) return;
    try {
      await chooseContentScope(next);
      setFailed(undefined);
    } catch (err) {
      setFailed(storageErrorText(err));
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-body-strong">Game content</span>
      <SegmentedControl
        label="Game content"
        options={OPTIONS}
        value={scope}
        onChange={(next) => void choose(next)}
        block
        describedBy={descId}
      />
      <p id={descId} className="text-caption text-ink-muted">
        {GAME_CONTENT_TEXT}
      </p>
      {failed !== undefined && (
        <p role="alert" className="text-caption text-danger">
          Could not change it: {failed}
        </p>
      )}
    </div>
  );
}
