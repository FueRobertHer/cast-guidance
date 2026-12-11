import { ArrowLeft, Download, Lock } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { storageErrorText } from '@/lib/storageErrors';
import { Button } from '@/ui/Button';
import { turnOnAllGameData } from '@/ui/gameContent';
import { cardClass } from '@/ui/surfaces';
import { readableName } from './readableNames';

/** What a locked sheet says, with the names of what it is built on outside the free rules. */
export function lockedSheetText(names: readonly string[]): string {
  return `This character uses content outside the free rules: ${names.map(readableName).join(', ')}. Nothing is lost. Turn on all game data to open it.`;
}

/**
 * A character built on content the free rules leave out (`outsideFreeRules`):
 * its class, subclass, species, background or a feat. Deriving it without
 * them shows wrong numbers that look right, and a rest or a heal could save
 * them, so in place of the sheet this says what is missing and offers the two
 * ways on: all game data on (asked first, as Settings asks), or the character
 * exported as it is. Nothing here can change the character: no tab, no Edit,
 * no conditions, no history. Turning all game data on opens the sheet where
 * it stands.
 */
export function LockedSheet({
  name,
  names,
  onExport,
}: {
  /** The character's name, the page's heading. */
  name: string;
  /** What it is built on outside the free rules, as `outsideFreeRules` names it. */
  names: readonly string[];
  /** The character export, as the sheet's menu runs it. */
  onExport: () => void;
}) {
  const [failed, setFailed] = useState<string>();
  const turnOn = async () => {
    try {
      await turnOnAllGameData();
      setFailed(undefined);
    } catch (err) {
      setFailed(storageErrorText(err));
    }
  };
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-20 flex min-h-header items-center gap-1 border-line border-b bg-bg py-1 pr-1 pl-1">
        <Link
          to="/"
          aria-label="Back to characters"
          className="tap shrink-0 rounded-control text-ink-muted hover:bg-surface-raised hover:text-ink"
        >
          <ArrowLeft size={20} />
        </Link>
        <h1 id="sheet-title" className="min-w-0 flex-1 truncate px-1 font-display text-title-sheet">
          {name.trim() || 'Unnamed character'}
        </h1>
      </header>
      <main className="flex-1 p-4">
        <section aria-labelledby="locked-sheet-text" className={`${cardClass} flex flex-col gap-3`}>
          <p id="locked-sheet-text" className="flex items-start gap-2 text-body">
            <Lock size={16} aria-hidden="true" className="mt-1 shrink-0 text-ink-muted" />
            <span>{lockedSheetText(names)}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="brand" onClick={() => void turnOn()}>
              Turn on all game data
            </Button>
            <Button variant="outline" onClick={onExport}>
              <Download size={16} aria-hidden="true" /> Export
            </Button>
          </div>
          {failed !== undefined && (
            <p role="alert" className="text-caption text-danger">
              Could not change it: {failed}
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
