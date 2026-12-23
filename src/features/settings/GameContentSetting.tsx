import { useId, useState } from 'react';
import type { ContentScope } from '@/data5e/contentScope';
import { DEFAULT_CONTENT_SCOPE, readContentScope } from '@/data5e/contentScopeSetting';
import { storageErrorText } from '@/lib/storageErrors';
import { chooseContentScope, useContentScope } from '@/stores/contentScope';
import { turnOnAllGameData } from '@/ui/gameContent';
import { SegmentedControl } from '@/ui/SegmentedControl';

/** What the two choices mean, under them. */
export const GAME_CONTENT_TEXT =
  'The free rules are the parts of the game its publisher lets anyone share. All game data adds everything else in the download, from many published books.';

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
    try {
      // Until the stored choice is read, `scope` is only the default: a tap then reads it first.
      if (next === (stored ?? (await readContentScope())).scope) return;
      // All game data asks first (`turnOnAllGameData`), as a locked sheet's button does.
      if (next === 'full') {
        if (!(await turnOnAllGameData())) return;
      } else {
        await chooseContentScope(next);
      }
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
