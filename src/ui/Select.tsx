import { ChevronDown } from 'lucide-react';
import type { ReactNode, SelectHTMLAttributes } from 'react';
import { entityShelf, MORE_BOOKS } from '@/data5e/bookShelf';
import type { Entity } from '@/data5e/copyMod';
import { fieldClass } from './TextField';

/**
 * A dropdown in the design's field (DS-001, the TextField guideline: one field
 * for every `input`, `select` and `textarea`), with its own chevron in place
 * of the browser's arrow. The label is the caller's: a `label` around it, an
 * `aria-label`, or `aria-labelledby`. `score` is for one that holds a number the
 * player reads as a score: bold, in tabular figures.
 */
export function Select({
  score = false,
  ...props
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'> & { score?: boolean }) {
  return (
    <div className="relative">
      <select
        {...props}
        className={`${fieldClass} appearance-none py-0 pr-9 leading-12 ${
          score ? 'font-bold tabular-nums' : ''
        }`}
      />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-muted"
      />
    </div>
  );
}

/**
 * A dropdown's options from game entries, the main books' first and the rest
 * (setting, partner, playtest and novelty books, monster races; see
 * `bookShelf.ts`) under a "More books" group after them, each in the order
 * given. A list with nothing from the main books has no group. Unlike the
 * card lists' row, a native group cannot fold: it is a heading in the list.
 */
export function ShelvedOptions<T extends Entity>({
  entries,
  option,
}: {
  entries: readonly T[];
  /** One entry's `option`, keyed. */
  option: (entry: T) => ReactNode;
}) {
  const main = entries.filter((e) => entityShelf(e) === 'main');
  const more = entries.filter((e) => entityShelf(e) === 'more');
  if (main.length === 0 || more.length === 0) return <>{entries.map(option)}</>;
  return (
    <>
      {main.map(option)}
      <optgroup label={MORE_BOOKS}>{more.map(option)}</optgroup>
    </>
  );
}
