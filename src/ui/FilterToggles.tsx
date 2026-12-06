import type { ReactNode } from 'react';
import { Chip } from './Chip';

/**
 * A group of filter chips any number of which can be on (DS-001 FilterChips):
 * chips in one group widen a list together, and with none on the list is
 * whole. Each is an outline pill, 32px to the eye in a 44px target, and an
 * `ink` pill while on, since selection is ink. They wrap rather than scroll,
 * so with large text none is hidden. For one choice out of several, with
 * counts, see `FilterChips`.
 */
export function FilterToggles<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** The group's accessible name, for what it filters ("Casting time"). */
  label: string;
  /**
   * Each chip: its words, and an icon drawn before them, hidden from assistive
   * tech. `name` is a fuller accessible name for words that are bare on their
   * own ("Level 3" for "3"); it must contain the words.
   */
  options: ReadonlyArray<{ value: T; label: string; icon?: ReactNode; name?: string }>;
  /** The chips that are on. */
  value: readonly T[];
  onChange: (value: T[]) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of inputs
    <div role="group" aria-label={label} className="-mx-1.5 flex flex-wrap">
      {options.map((option) => {
        const on = value.includes(option.value);
        return (
          <Chip
            key={option.value}
            tone="outline"
            pressed={on}
            aria-label={option.name}
            onClick={() =>
              onChange(on ? value.filter((v) => v !== option.value) : [...value, option.value])
            }
          >
            {option.icon}
            {option.label}
          </Chip>
        );
      })}
    </div>
  );
}
