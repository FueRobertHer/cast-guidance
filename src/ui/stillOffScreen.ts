import { type RefObject, useEffect } from 'react';

/**
 * Condition loops well off the screen hold still, as the condition effects spec
 * asks once frames drop. React listens for animation events at its root, so the
 * browser wakes the main thread for every loop's every iteration, seen or not.
 * On an emulated phone (Pixel 7, CPU slowed 4 times) a Play tab wearing every
 * condition ran 115 loops and kept the main thread about 70% busy whether 7 or
 * 72 of them were in view, and scrolling it fell from 60 to 35 frames a second.
 *
 * One observer watches every face that wears a condition. A face's root (`.cx`,
 * which is `display: contents`, so it has no box to watch) takes
 * `data-cx-away` while its face is more than a quarter of the screen's height
 * away, and chipFace.css stops it there as it stops `.cx-still`: the still
 * pose. The margin starts its loops again before the face scrolls in. The
 * observer goes once no face needs it.
 */

const AWAY = 'data-cx-away';

let shared: IntersectionObserver | undefined;
let watched = 0;

/** Watches `face` until the returned function is called. */
function watchFace(face: Element): () => void {
  const watch = (shared ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        entry.target.parentElement?.toggleAttribute(AWAY, !entry.isIntersecting);
      }
    },
    { rootMargin: '25% 0px' },
  ));
  watch.observe(face);
  watched += 1;
  return () => {
    watch.unobserve(face);
    face.parentElement?.removeAttribute(AWAY);
    watched -= 1;
    if (watched === 0 && shared === watch) {
      watch.disconnect();
      shared = undefined;
    }
  };
}

/**
 * Watches `face` while `moving` (it wears a condition, and effects animate).
 * Without IntersectionObserver (jsdom, an old browser) it does nothing, and the
 * loops run wherever they are.
 */
export function useStillOffScreen(face: RefObject<HTMLElement | null>, moving: boolean): void {
  useEffect(() => {
    const el = face.current;
    if (!moving || el === null || typeof IntersectionObserver === 'undefined') return;
    return watchFace(el);
  }, [face, moving]);
}
