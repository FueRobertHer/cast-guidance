/**
 * The credit the free rules carry. They are the entries the game data marks
 * as SRD 5.1 (`srd`) or SRD 5.2 (`srd52`), see `data5e/contentScope.ts`, and
 * Wizards of the Coast released both documents under CC BY 4.0, which asks a
 * reuser to credit the work in the words the licensor gives. Each statement
 * here is the one its document's legal page asks for, word for word; the 2024
 * rules are credited to SRD 5.2.1, the current release of SRD 5.2.
 *
 * Settings' About shows both always (`ContentAttribution`), since a device
 * can hold sheets built on either set of rules. README.md and
 * docs/content-notice.md carry the same text, and `attribution.test.ts`
 * keeps the three in step.
 */
export const SRD_ATTRIBUTIONS = [
  'This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.',
  'This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.',
] as const;

/**
 * Said after the statements while all game data is on: the rest of what the
 * device shows is not covered by them.
 */
export const ALL_GAME_DATA_NOTE =
  'With all game data on, this device also shows content from other published books. That content is not under this license and belongs to its publishers.';
