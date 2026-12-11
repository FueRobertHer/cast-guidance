// @vitest-environment node
/**
 * The SRD attribution is said in three places: Settings' About
 * (`attribution.ts`), README.md and docs/content-notice.md. A statement
 * corrected in one and not the others would leave a copy that no longer
 * matches the document's legal page, so each copy must hold the same words.
 * Files are loaded raw through `import.meta.glob`, as in
 * `src/architecture.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { ALL_GAME_DATA_NOTE, SRD_ATTRIBUTIONS } from './attribution';

const docs = import.meta.glob(['/README.md', '/docs/content-notice.md'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** A Markdown file's words, with block quote marks and line breaks read as single spaces. */
function words(markdown: string): string {
  return markdown.replace(/^\s*>\s?/gm, '').replace(/\s+/g, ' ');
}

const CC_BY_4 = 'https://creativecommons.org/licenses/by/4.0/legalcode';

describe('the SRD attribution', () => {
  it('names each document, Wizards of the Coast and the CC BY 4.0 license', () => {
    expect(SRD_ATTRIBUTIONS).toHaveLength(2);
    for (const [statement, document] of [
      [SRD_ATTRIBUTIONS[0], 'SRD 5.1'],
      [SRD_ATTRIBUTIONS[1], 'SRD 5.2.1'],
    ] as const) {
      expect(statement).toContain(`(“${document}”) by Wizards of the Coast LLC`);
      expect(statement).toContain(CC_BY_4);
    }
  });

  it.each(['/README.md', '/docs/content-notice.md'])('is in %s word for word', (path) => {
    const text = docs[path];
    expect(text, path).toBeDefined();
    for (const statement of SRD_ATTRIBUTIONS) expect(words(text ?? '')).toContain(statement);
  });

  it('records the all game data line in the content notice', () => {
    expect(words(docs['/docs/content-notice.md'] ?? '')).toContain(ALL_GAME_DATA_NOTE);
  });
});
