import { BookOpen } from 'lucide-react';
import { useRef } from 'react';
import type { ContentScope } from '@/data5e/contentScope';
import { announce } from '@/stores/announcer';
import { chooseContentScope, useContentScope } from '@/stores/contentScope';
import { notifyFailure } from '@/stores/notices';
import { Banner, BannerAction } from './Banner';
import { focusHeading } from './SaveConflictBanner';

/** What the banner says, and its two answers. */
export const FREE_RULES_CHOICE = {
  text: 'Cast Guidance now starts with the free rules. This device already has all game data. Keep it, or switch?',
  keep: 'Keep all game data',
  free: 'Use the free rules',
} as const;

/** What a screen reader hears once the choice is stored, since the banner goes with it. */
export const FREE_RULES_CHOSEN_TEXT: Readonly<Record<ContentScope, string>> = {
  full: 'Keeping all game data.',
  srd: 'Showing the free rules.',
};

/**
 * The one question a device that held the game data before the free rules
 * were the default is asked: keep all of it, or switch. The version 7
 * upgrade (`db/db.ts`) keeps all game data and marks the choice pending, so
 * nothing changes on screen until it is answered, and this asks on every
 * launch until it is. Either answer is stored as the Settings control stores
 * one, which clears the question; Settings, Game content, changes it later.
 *
 * A banner (DS-001), in the page above the screen rather than over it, so it
 * never stands between the player and their sheet. A guide banner with two
 * actions, as the theme's Keep or Go back is: each answer is a choice, not a
 * dismissal. Keeping needs no confirmation, since it changes nothing that is
 * on screen. The outcome is said once, and focus moves to the page's heading,
 * because the banner and the button that had focus are what goes away.
 */
export function FreeRulesChoiceBanner() {
  const pending = useContentScope()?.pending === true;
  /** Set from the tap itself, so a second tap before the write lands does nothing. */
  const busy = useRef(false);
  if (!pending) return null;

  const choose = (scope: ContentScope, label: string) => {
    if (busy.current) return;
    busy.current = true;
    void chooseContentScope(scope).then(
      () => {
        busy.current = false;
        announce(FREE_RULES_CHOSEN_TEXT[scope], { key: 'content-scope', repeat: true });
        focusHeading();
      },
      (error: unknown) => {
        busy.current = false;
        notifyFailure(label, error);
      },
    );
  };

  return (
    <Banner
      tone="guide"
      icon={BookOpen}
      actions={
        <>
          <BannerAction tone="guide" onClick={() => choose('full', FREE_RULES_CHOICE.keep)}>
            {FREE_RULES_CHOICE.keep}
          </BannerAction>
          <BannerAction
            tone="guide"
            emphasis="secondary"
            onClick={() => choose('srd', FREE_RULES_CHOICE.free)}
          >
            {FREE_RULES_CHOICE.free}
          </BannerAction>
        </>
      }
    >
      {FREE_RULES_CHOICE.text}
    </Banner>
  );
}
