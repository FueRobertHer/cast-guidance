import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { scrollBehavior } from '@/lib/motion';
import { chipClass } from '@/ui/Chip';
import type { PlaySectionId } from './PlaySection';

/** A part of Play the jump strip can take a player to: a folding card, the HP card or the rests. */
export type PlayPartId = 'vitals' | 'rests' | PlaySectionId;

/**
 * Each part's pill. The cards keep their own titles, and Spellcasting's names
 * the class ("Cleric spellcasting"), so its pill has one word of its own.
 */
const LABELS: Record<PlayPartId, string> = {
  vitals: 'HP',
  resources: 'Resources',
  attacks: 'Attacks',
  actions: 'Actions',
  'combat-options': 'Keep in mind',
  spellcasting: 'Spells',
  'granted-spells': 'Granted spells',
  rests: 'Rests',
};

const PREFIX = 'play-';

/** The DOM id of a part's `<section>`, which its pill links to: `play-attacks`. */
export function playPartId(id: PlayPartId): string {
  return `${PREFIX}${id}`;
}

/**
 * Classes for a part's `<section>`: a jump stops 16px below the sticky header
 * (the page's `scroll-padding-top` already clears the header), and the focus
 * a jump gives it draws no ring round the whole card; Tab carries on from
 * inside it, where each control draws its own. Only while focused: a card's
 * theme frame is its outline (decor.css), which a plain `outline-none` would
 * take away for good.
 */
export const PLAY_PART = 'scroll-mt-4 focus:outline-none';

function isPart(id: string): id is PlayPartId {
  return Object.hasOwn(LABELS, id);
}

/** The parts drawn in the Play tab `tab`, in the order they are drawn. */
function partsIn(tab: ParentNode): PlayPartId[] {
  const parts: PlayPartId[] = [];
  for (const section of tab.querySelectorAll(`section[id^="${PREFIX}"]`)) {
    const id = section.id.slice(PREFIX.length);
    if (isPart(id)) parts.push(id);
  }
  return parts;
}

const same = (a: readonly PlayPartId[], b: readonly PlayPartId[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Moves focus to a part as a skip link would, so Tab carries on from there
 * rather than from the pill at the top of the page. The section can take focus
 * only for the moment, as SkipLink does with `<main>`: a lasting tabindex
 * would let a click anywhere on the card take focus too.
 */
function focusPart(section: HTMLElement): void {
  if (!section.hasAttribute('tabindex')) {
    section.tabIndex = -1;
    section.addEventListener('blur', () => section.removeAttribute('tabindex'), { once: true });
  }
  section.focus({ preventScroll: true });
}

/** A click a link should take as it would without script: new tab, window, download. */
function modifiedClick(event: MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * The jump strip (DS PlaySection): on a phone, a row of pills at the top of the
 * Play tab, one for each part that is drawn, in the order the parts are drawn,
 * so Spells or the rests, thousands of pixels down, are one tap away. From
 * `lg` it is gone: both columns are in sight. In the page's flow, not sticky
 * (a second sticky bar would need the header's height and its unsticking on a
 * short screen); it scrolls sideways when the pills outrun the screen.
 *
 * It reads the parts from the page rather than from the tab's state: each
 * card decides for itself whether it is drawn (Keep in mind draws nothing with
 * nothing to keep in mind), and a card that is drawn has a `<section>` with
 * the id `playPartId` gives it. It reads them after each render of the tab
 * (a card it draws or drops, the rests moving between columns) and whenever
 * the second column's cards come or go on their own (`data-play-other`, whose
 * children they are). Its own tab is the closest `data-play-tab` around it.
 */
export function PlayQuickJump() {
  const nav = useRef<HTMLElement>(null);
  const [parts, setParts] = useState<readonly PlayPartId[]>([]);
  // Every render: the tab renders this strip, so a change it draws reaches here.
  useLayoutEffect(() => {
    const tab = nav.current?.closest('[data-play-tab]');
    if (tab == null) return;
    const now = partsIn(tab);
    setParts((was) => (same(was, now) ? was : now));
  });
  useEffect(() => {
    const tab = nav.current?.closest('[data-play-tab]');
    const other = tab?.querySelector('[data-play-other]');
    if (tab == null || other == null) return;
    const watch = new MutationObserver(() => {
      const now = partsIn(tab);
      setParts((was) => (same(was, now) ? was : now));
    });
    watch.observe(other, { childList: true });
    return () => watch.disconnect();
  }, []);

  const jump = (event: MouseEvent<HTMLAnchorElement>, id: PlayPartId) => {
    if (modifiedClick(event)) return;
    const section = document.getElementById(playPartId(id));
    if (section === null) return;
    event.preventDefault();
    // Focus first, without a scroll of its own, so it cannot cut the smooth
    // scroll short.
    focusPart(section);
    section.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  };

  // The pills' transparent tap border reaches 6px past their outline. Below,
  // a negative margin gives it back, so the pills sit as far above the HP card
  // as the cards do from each other; above, it keeps them clear of the header.
  return (
    <nav
      ref={nav}
      aria-label="Jump to section"
      hidden={parts.length === 0}
      className="-mb-1.5 lg:hidden"
    >
      <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {parts.map((id) => (
          <li key={id} className="shrink-0">
            <a
              href={`#${playPartId(id)}`}
              onClick={(event) => jump(event, id)}
              className={`${chipClass('outline')} whitespace-nowrap`}
            >
              {LABELS[id]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
