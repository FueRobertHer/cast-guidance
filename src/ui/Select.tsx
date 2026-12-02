import { ChevronDown } from 'lucide-react';
import type { SelectHTMLAttributes } from 'react';
import { fieldClass } from './TextField';

/**
 * A dropdown in the design's field (DS-001, the TextField guideline: one field
 * for every `input`, `select` and `textarea`), with its own chevron in place
 * of the browser's arrow. The label is the caller's: a `label` around it, an
 * `aria-label`, or `aria-labelledby`.
 */
export function Select(props: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'>) {
  return (
    <div className="relative">
      <select {...props} className={`${fieldClass} appearance-none py-0 pr-9 leading-12`} />
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-muted"
      />
    </div>
  );
}
