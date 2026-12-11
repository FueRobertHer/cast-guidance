import { type SrdVersion, srdVersionOf } from '@/data5e/contentScope';
import type { Entity } from '@/data5e/copyMod';
import { isBook2024 } from '@/data5e/rulesVersion';
import {
  hasHomebrewTitle,
  isHomebrewSource,
  sourceAbbreviation,
  sourceName,
} from '@/data5e/sourceNames';
import { badgeClass } from './Badge';

/** Titles like "Player's Handbook (2024)" already carry the year. */
const HAS_YEAR = /\(20\d\d\)/;

/** Full title for a source, with the edition spelled out when the title doesn't. */
export function sourceBadgeLabel(source: string): string {
  const full = sourceName(source);
  // A brew's own title stays as written, even on a code an official book shares:
  // the edition belongs to that book, and the brew's rows do not read as 2024.
  const rulesBook = isBook2024(source) && !hasHomebrewTitle(source);
  return rulesBook && !HAS_YEAR.test(full) ? `${full} (2024 rules)` : full;
}

/**
 * The SRD a badge names in place of `entity`'s book: under the free rules
 * (`freeRulesOnly`), an official entry is on the screen because an SRD's flag
 * marks it (`srdVersionOf`), so its badge reads "SRD 5.1" or "SRD 5.2". Under
 * all game data, and for homebrew, undefined: the book.
 */
export function srdBadgeOf(entity: Entity, freeRulesOnly: boolean): SrdVersion | undefined {
  if (!freeRulesOnly) return undefined;
  const source = typeof entity.source === 'string' ? entity.source : '';
  return isHomebrewSource(source) ? undefined : srdVersionOf(entity);
}

/**
 * How a printing is named: the short text its badge or chip shows, its title
 * as a badge's hover gives it (`sourceBadgeLabel`), its name as a page spells
 * it out (`sourceName`), and what its chip says to a screen reader. Its
 * book's, or under the free rules the SRD's (`srdBadgeOf`): "SRD 5.1", and
 * "System Reference Document 5.1" for the rest.
 */
export function printingName(
  source: string,
  srd?: SrdVersion,
): { short: string; title: string; name: string; spoken: string } {
  if (srd === undefined) {
    return {
      short: sourceAbbreviation(source),
      title: sourceBadgeLabel(source),
      name: sourceName(source),
      spoken: sourceChipLabel(source),
    };
  }
  const short = `SRD ${srd}`;
  const title = `System Reference Document ${srd}`;
  return { short, title, name: title, spoken: `${short}, ${title}` };
}

/**
 * What a printing's chip says to a screen reader: the short name it shows,
 * then the title, once only when they are the same words (a file that gives
 * its book an abbreviation and no title).
 */
export function sourceChipLabel(source: string): string {
  const shown = sourceAbbreviation(source);
  const label = sourceBadgeLabel(source);
  return label === shown ? shown : `${shown}, ${label}`;
}

/**
 * The book an entity came from. The code alone ("PHB", "TCE") is only legible
 * to someone who already reads 5etools shorthand, so the full title travels
 * with it two ways: `title` for a desktop hover, and visually-hidden text for
 * screen readers.
 *
 * Deliberately not `<abbr title>`: iOS VoiceOver ignores `title` entirely and
 * NVDA only announces it behind a non-default setting, so on the platform this
 * app is built for that markup would have expanded to nothing. Real (hidden)
 * text is announced everywhere. Touch users, who have no hover either, get the
 * title as visible text on the library detail page and in every ⓘ drawer.
 *
 * Every book's badge is the neutral one, the newest book's included (DS-001):
 * a green 2024 badge read as a status rather than as where a rule comes from.
 */
export function SourceBadge({
  source,
  srd,
  /**
   * Set when the full title is already visible right beside the badge. The
   * badge then carries no text of its own, so a screen reader reads the book
   * once instead of twice in a row.
   */
  titleShownNearby = false,
}: {
  source: string;
  /** The SRD to name in place of the book, under the free rules (`srdBadgeOf`). */
  srd?: SrdVersion | undefined;
  titleShownNearby?: boolean;
}) {
  const { short: text, title: label } = printingName(source, srd);
  // Cut past 6rem, as the Library's badge is: a homebrew code with no short
  // name to show can run to forty letters.
  const className = `${badgeClass()} max-w-24 uppercase`;
  const shown = <span className="min-w-0 truncate">{text}</span>;

  if (titleShownNearby) {
    return (
      <span aria-hidden="true" className={className}>
        {shown}
      </span>
    );
  }
  return (
    <span title={label} className={className}>
      <span aria-hidden="true" className="min-w-0 truncate">
        {text}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
