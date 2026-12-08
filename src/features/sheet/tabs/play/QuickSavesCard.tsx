import type { MouseEvent } from 'react';
import type { CharacterDoc, DerivedSheet } from '@/engine/types';
import { setShowSaves, showSavesSpeech } from '@/lib/playPrefs';
import { announce } from '@/stores/announcer';
import type { useIgnoreOnce } from '@/ui/d20Tests';
import { SaveChips } from '../../SaveChips';

/** What takes focus: the first control of the card after the strip. */
const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]';

/**
 * The saving throws on Play (DS SaveStrip): the Stats tab's chips, the same
 * rolls, under the stat strip, six across where they fit (`compact`, a 390px
 * phone and the first column from `lg`). Off until the player turns it on; its Hide
 * turns it off for every character. Hide leaves with the strip, so focus goes
 * on to the next card's first control rather than falling to the page.
 */
export function QuickSavesCard({
  sheet,
  built,
  doc,
  ignore,
}: {
  sheet: DerivedSheet;
  built: DerivedSheet;
  doc: CharacterDoc;
  ignore: ReturnType<typeof useIgnoreOnce>;
}) {
  const hide = (event: MouseEvent<HTMLButtonElement>) => {
    const next = event.currentTarget
      .closest('section')
      ?.nextElementSibling?.querySelector<HTMLElement>(FOCUSABLE);
    setShowSaves(false);
    announce(showSavesSpeech(false), { key: 'saves-on-play' });
    next?.focus();
  };
  return (
    <SaveChips
      sheet={sheet}
      built={built}
      doc={doc}
      ignore={ignore}
      compact
      action={
        <button
          type="button"
          onClick={hide}
          aria-label="Hide saving throws"
          className="tap px-1 font-semibold text-caption text-ink-muted underline decoration-line-strong underline-offset-3 hover:text-ink"
        >
          Hide
        </button>
      }
    />
  );
}
