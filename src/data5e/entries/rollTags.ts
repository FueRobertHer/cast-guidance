/**
 * Which dice tags are rolled. Shared by the sheet's roll chips and the upcast
 * reader, so a spell's text means the same to both, whoever wrote it.
 *
 * Relative imports only: the data audit loads the cast rolls under plain Bun.
 */

/**
 * Whether a tag's dice are written about rather than rolled, by how the tag
 * is written:
 * - a `dice` tag shows a number in place of its dice, a value printed in a
 *   stat block (Animate Objects' "STR 4" is `{@dice 1d20-3|4}`); a `damage`
 *   tag showing a number is still its damage, shown as the average, or
 * - an "s" follows it, a word naming dice ("the two {@dice d10}s").
 *
 * `shown` is the tag's second part, if it has one; `after` is the text right
 * after the tag's closing brace.
 */
export function namesDice(
  kind: 'damage' | 'dice',
  shown: string | undefined,
  after: string,
): boolean {
  if (kind === 'dice' && shown !== undefined && /^\s*[+-]?\d+\s*$/.test(shown)) return true;
  return /^s(?!\p{L})/iu.test(after);
}
