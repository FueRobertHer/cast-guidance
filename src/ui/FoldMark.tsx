import { ChevronRight } from 'lucide-react';

/**
 * The mark before a fold's words, in place of the browser's own triangle: it
 * points right while closed and down while open. The `details` it opens carries
 * `group/fold`, a named group, so a fold inside an open card does not turn with
 * the card. A chevron at the far end of a card's heading points down, then up.
 */
export function FoldMark() {
  return (
    <ChevronRight
      size={16}
      aria-hidden="true"
      className="shrink-0 text-ink-muted transition-transform group-open/fold:rotate-90"
    />
  );
}
