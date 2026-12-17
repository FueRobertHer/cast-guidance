import { readFile } from 'node:fs/promises';
import { type Download, expect, type Locator, type Page } from '@playwright/test';
import type { FilePayload } from '../fixtures/characterFile.ts';
import { MIRROR_PATHS, PINNED_TAG } from '../fixtures/mirror.ts';
import { countDataFiles } from './idb.ts';

/** `OFFLINE_ANNOUNCED_KEY` in `src/features/onboarding/OfflineReadyNotice.tsx`. */
const OFFLINE_ANNOUNCED_KEY = 'cast-guidance:offline-ready-announced';

/**
 * UI flows shared by the specs. Locators are roles and accessible names only,
 * kept here so a copy change touches one file.
 */

/** The getting-started card's dismiss button, on the roster until it is used. */
export function gettingStartedDismiss(page: Page): Locator {
  return page.getByRole('button', { name: 'Got it, hide this' });
}

/**
 * The getting-started checklist, named by its heading, which goes on to say
 * how many of its items are done.
 */
export function gettingStartedCard(page: Page): Locator {
  return page.getByRole('region', { name: /^Ready for the table/ });
}

/** `ONBOARDING_KEY` in `src/stores/onboarding.ts`. */
const ONBOARDING_KEY = 'cast-guidance:onboarding';

/**
 * Brings the getting-started card back on the next roster load and keeps it
 * there: the specs otherwise hide it as soon as it shows, and the hiding is
 * remembered. Call on a page already at the app's origin.
 */
export async function keepGettingStarted(page: Page): Promise<void> {
  await page.removeLocatorHandler(gettingStartedDismiss(page));
  await page.evaluate((key) => localStorage.removeItem(key), ONBOARDING_KEY);
}

/**
 * Everything but the announcer's screen-reader-only lines (A11Y-002). A toast
 * is a plain visual whose words are also said through the announcer, so a
 * text locator for the toast matches its spoken copy too; this is the one
 * place a spec reaches past roles and names, to tell the two apart.
 */
export function onScreen(page: Page): Locator {
  return page.locator('xpath=//*[not(ancestor-or-self::*[@data-announcer])]');
}

/**
 * The lines the announcer is saying, or has said in the last few seconds, in
 * one region or (`any`) in both.
 */
export function announcements(
  page: Page,
  politeness: 'polite' | 'assertive' | 'any' = 'polite',
): Locator {
  const region = politeness === 'any' ? '[data-announcer]' : `[data-announcer="${politeness}"]`;
  return page.locator(`${region} > *`);
}

/**
 * The one-time "Ready to use offline" notice: a toast near the bottom of the
 * screen that hides itself after a few seconds.
 */
export function offlineReadyNotice(page: Page): Locator {
  // The notice toast only: a lasting line elsewhere with the same words (the
  // getting-started card has had one) would hold the overlay handler waiting
  // forever.
  return page.getByTestId('notice-toast').filter({ hasText: 'Ready to use offline' });
}

/**
 * Keeps the app's unbidden UI out of the specs' way. Playwright runs a locator
 * handler whenever its locator is visible before an action or an assertion,
 * so neither depends on when these first render:
 * - the roster's getting-started card is dismissed (the dismissal persists in
 *   that profile, as it would for a person);
 * - the "Ready to use offline" notice is waited out (Playwright waits for it
 *   to hide after the empty handler), since it can cover controls near the
 *   bottom of the screen.
 * A spec that asserts on either removes its handler first.
 */
export async function handleOverlays(page: Page): Promise<void> {
  await page.addLocatorHandler(gettingStartedDismiss(page), async (button) => {
    await button.click();
  });
  await page.addLocatorHandler(offlineReadyNotice(page), async () => undefined);
}

/** A value in Settings' storage and data list, by its label. */
export function settingsValue(page: Page, label: string): Locator {
  // Whole words, so `Download` is not also any longer label that holds it.
  return page
    .locator('dt', { hasText: new RegExp(`^${label}$`) })
    .locator('xpath=following-sibling::dd[1]');
}

/**
 * Opens Settings and waits until the data layer has settled: the download
 * queue is done and every file is cached. A check that something did not
 * happen (no download, no notice) is only meaningful after this. Settings
 * counts the cached files again as they land, so this also waits out an
 * install still running.
 */
export async function expectDataSettled(page: Page): Promise<void> {
  await page.goto('/settings');
  await expect(settingsValue(page, 'Download')).toHaveText('Complete');
  await expect(settingsValue(page, 'Offline compendium')).toHaveText('Ready');
}

/** The data banner's failure alert (a failed download or a failed install), with its Retry. */
export function dataFailureBanner(page: Page, text: string | RegExp): Locator {
  return page.getByRole('alert').filter({ hasText: text });
}

/** The data banner's download progress bar. */
export function dataProgress(page: Page): Locator {
  return page.getByRole('progressbar', { name: 'Downloading game data' });
}

/** The toast that offers a newer data release found at boot (not its spoken copy). */
export function dataUpdateToast(page: Page, tag: string): Locator {
  return page.getByText(`Game data ${tag} is available`).and(onScreen(page)).locator('xpath=..');
}

/**
 * In Settings: asks the mirror for releases, picks `tag` and confirms the
 * install. Returns once the confirmation has closed; the install runs on.
 */
export async function startDataInstall(page: Page, tag: string): Promise<void> {
  await page.getByRole('button', { name: 'Check for data updates' }).click();
  await page.getByLabel('Switch version').selectOption(tag);
  const confirm = page.getByRole('dialog', { name: `Install data version ${tag}?` });
  await confirm.getByRole('button', { name: 'Install' }).click();
  await expect(confirm).toBeHidden();
}

/** Opens the library's species list and waits for `present` to be listed. */
export async function gotoRaces(page: Page, present: string): Promise<void> {
  await page.goto('/library/race');
  await expect(libraryEntry(page, present)).toBeVisible();
}

/** A row of the library list on screen, by its exact name. */
export function libraryEntry(page: Page, name: string): Locator {
  return page.getByRole('main').getByText(name, { exact: true });
}

/** The empty roster's line, drawn in the same render as the getting-started card. */
export function emptyRosterLine(page: Page): Locator {
  return page.getByRole('main').getByText(/^No characters yet/);
}

/** Opens the roster and waits for it. */
export async function gotoRoster(page: Page): Promise<void> {
  await page.goto('/');
  await expect(rosterHeading(page)).toBeVisible();
}

export function rosterHeading(page: Page): Locator {
  return page.getByRole('heading', { level: 1, name: 'Characters' });
}

/** The link a roster row opens its character with. */
export function characterLink(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .getByRole('link', { name: new RegExp(`^${escapeRegExp(name)}\\b`) });
}

/** The roster's one primary action, which asks which way to make a character. */
export function newCharacterButton(page: Page): Locator {
  return page.getByRole('button', { name: 'New character', exact: true });
}

/** The New character sheet: the guided wizard or a blank sheet. */
export function newCharacterSheet(page: Page): Locator {
  return page.getByRole('dialog', { name: 'New character' });
}

/** The roster header's import button. */
export function importButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Import a character file' });
}

/** Opens New character's choice of how to make one and returns the sheet. */
export async function openNewCharacter(page: Page): Promise<Locator> {
  await newCharacterButton(page).click();
  const sheet = newCharacterSheet(page);
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Creates a character from a blank sheet on the roster and returns its id. */
export async function createBlankCharacter(page: Page): Promise<string> {
  const sheet = await openNewCharacter(page);
  await sheet.getByRole('button', { name: /^Blank sheet/ }).click();
  await page.waitForURL(/\/c\/[^/]+\/build$/);
  const id = /\/c\/([^/]+)\/build$/.exec(new URL(page.url()).pathname)?.[1];
  if (id === undefined) throw new Error(`No character id in ${page.url()}`);
  return id;
}

/** Opens a roster row's actions sheet and returns it. */
export async function openCharacterActions(page: Page, name: string): Promise<Locator> {
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  const sheet = page.getByRole('dialog', { name });
  await expect(sheet).toBeVisible();
  return sheet;
}

export async function renameCharacter(page: Page, from: string, to: string): Promise<void> {
  const actions = await openCharacterActions(page, from);
  await actions.getByRole('button', { name: 'Rename' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename hero' });
  await dialog.getByRole('textbox', { name: 'Rename hero' }).fill(to);
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: `Actions for ${to}` })).toBeVisible();
}

export async function deleteCharacter(page: Page, name: string): Promise<void> {
  const actions = await openCharacterActions(page, name);
  await actions.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: `Delete ${name}?` });
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('button', { name: `Actions for ${name}` })).toHaveCount(0);
}

/** Exports a character from the roster and returns the download and its parsed JSON. */
export async function exportCharacter(
  page: Page,
  name: string,
): Promise<{ download: Download; json: Record<string, unknown> }> {
  const actions = await openCharacterActions(page, name);
  const downloading = page.waitForEvent('download');
  await actions.getByRole('button', { name: /^Export/ }).click();
  const download = await downloading;
  const file = await download.path();
  const json = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  return { download, json };
}

/** Imports a file through the roster header's import button. */
export async function importCharacterFile(page: Page, file: FilePayload | string): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await importButton(page).click();
  const chooser = await choosing;
  await chooser.setFiles(file);
}

/**
 * The import preview a file opens before anything is written (IMP-002): a
 * dialog titled with what it would import.
 */
export function importPreview(page: Page, title: string): Locator {
  return page.getByRole('dialog', { name: title });
}

/**
 * Answers an open import preview with Import (or Cancel) and waits for the
 * outcome. The roster closes the preview before it writes and puts the
 * outcome on its import line after the write commits, so a closed dialog is
 * not enough there: a navigation then (a `page.goto`) could abort the write,
 * and the character would not be there. The Workshop keeps the preview up
 * until the write settles, then puts the outcome on its page, or, when the
 * write failed, brings its Import sheet back with the reason, which this
 * throws with.
 */
export async function answerImportPreview(
  page: Page,
  title: string,
  answer: 'Import' | 'Cancel' = 'Import',
): Promise<void> {
  const dialog = importPreview(page, title);
  await dialog.getByRole('button', { name: answer, exact: true }).click();
  await expect(dialog).toBeHidden();
  // An outcome from an earlier import can still be on the page, beside the
  // sheet's own line, so any line with words in it will do.
  await expect(page.locator('[data-import-status]').filter({ hasText: /\S/ })).not.toHaveCount(0);
  // A failure fills the sheet's own line as it hides the preview. A Cancel can
  // show the sheet for a moment before it closes, with that line still empty.
  const why = page
    .getByRole('dialog', { name: 'Import', exact: true })
    .locator('[data-import-status]')
    .filter({ hasText: /\S/ });
  if ((await why.count()) > 0) {
    throw new Error(`The import did not land: ${await why.first().textContent()}`);
  }
}

/**
 * Opens the Workshop's Import sheet on the Collections shelf: the way in a
 * player takes from Import a file or a link.
 */
export async function openImportSheet(page: Page): Promise<Locator> {
  await page.goto('/workshop?shelf=collections&import=');
  const sheet = page.getByRole('dialog', { name: 'Import', exact: true });
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * Reads a homebrew file in the open Import sheet: the file chosen, then Read
 * it, which swaps the sheet for the import preview.
 */
export async function readInImportSheet(page: Page, file: FilePayload): Promise<void> {
  const sheet = page.getByRole('dialog', { name: 'Import', exact: true });
  const choosing = page.waitForEvent('filechooser');
  await sheet.getByRole('button', { name: 'Choose a file', exact: true }).click();
  await (await choosing).setFiles(file);
  await sheet.getByRole('button', { name: 'Read it', exact: true }).click();
}

/** Imports a homebrew file through the Workshop's Import sheet, up to its preview. */
export async function importHomebrewFile(page: Page, file: FilePayload): Promise<void> {
  await openImportSheet(page);
  await readInImportSheet(page, file);
}

/**
 * Opens the roster and waits for the data install to finish: every file of
 * the release stored and the download banner gone. A page scanned or measured
 * before this can still change under the check. `paths` are the release's
 * files, for a spec that serves another release than the suite's.
 */
export async function gotoRosterSettled(
  page: Page,
  paths: readonly string[] = MIRROR_PATHS,
): Promise<void> {
  await gotoRoster(page);
  await expect.poll(() => countDataFiles(page, PINNED_TAG)).toBe(paths.length);
  await expect(page.getByRole('progressbar', { name: 'Downloading game data' })).toBeHidden();
}

/**
 * Waits until no finite animation or transition is running: a sheet has slid
 * in, a toast has settled. Infinite ones (a spinner) are left out, since they
 * never end, and so is the roll toast's timer bar (`toast-timer`), which
 * drains for as long as a result stays up and moves nothing else. A check made
 * mid-animation sees half-faded colours and moving boxes.
 */
export async function animationsSettled(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY)
      .filter((a) => !(a instanceof CSSAnimation && a.animationName === 'toast-timer'))
      .every((a) => a.playState !== 'running'),
  );
}

/**
 * Marks the one-time "Ready to use offline" notice as already shown, before
 * any page script runs, so it cannot appear part way through a check. A spec
 * about the notice itself does not call this.
 */
export async function skipOfflineReadyNotice(page: Page): Promise<void> {
  await page.addInitScript((key) => {
    localStorage.setItem(key, 'e2e');
  }, OFFLINE_ANNOUNCED_KEY);
}

/**
 * The sheet's tab bar, in order, by label, and their paths. Spells is there
 * for a character with spellcasting, and on its own route for any character.
 */
export const SHEET_TABS = {
  Play: '',
  Stats: '/stats',
  Spells: '/spells',
  Items: '/inventory',
  Features: '/features',
} as const;
export type SheetTab = keyof typeof SHEET_TABS;

/** Every screen of the sheet: the tabs, and Build, which the header's Edit opens. */
export const SHEET_PAGES = { ...SHEET_TABS, Build: '/build' } as const;
export type SheetPage = keyof typeof SHEET_PAGES;

/** The sheet header's way into Build, named for the choices left to make. */
export function editLink(page: Page): Locator {
  return page.getByRole('banner').getByRole('link', { name: /^Edit character/ });
}

/** The sheet header's overflow menu button (History, Duplicate, Print, Export, Delete). */
export function sheetMenuButton(page: Page): Locator {
  return page.getByRole('button', { name: 'More: history, duplicate, print, export, delete' });
}

/** Text that means a page is still waiting; none of it may outlast the state it resolves to. */
export const SPINNERS =
  /^(Loading…|Loading character…|Loading game data…|Deriving…|Loading spell list…|Loading spell…)$/;

/**
 * Opens a character sheet screen by its label, and waits for it: its tab in
 * the bar marked current, or Edit on Build (the router renders a lazy route
 * only once its module is in), the character loaded into the header, and the
 * screen past its placeholder. The header is in before the game data the
 * screen is derived from, so a check made then measures a placeholder and
 * finds none of the screen's folds.
 */
export async function gotoSheetTab(page: Page, id: string, label: SheetPage): Promise<void> {
  await page.goto(`/c/${id}${SHEET_PAGES[label]}`);
  const current =
    label === 'Build'
      ? editLink(page)
      : page
          .getByRole('navigation', { name: 'Character sheet' })
          .getByRole('link', { name: label, exact: true });
  await expect(current).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('…');
  await expect(page.getByText(SPINNERS)).toHaveCount(0);
}

/** Opens Build from the header's Edit, as from any tab, and waits for it. */
export async function openBuild(page: Page): Promise<void> {
  await editLink(page).click();
  await expect(editLink(page)).toHaveAttribute('aria-current', 'page');
}

/** Opens the sheet header's overflow menu and returns it. */
export async function openSheetMenu(page: Page): Promise<Locator> {
  await sheetMenuButton(page).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu;
}

/** Opens the character's history from the overflow menu and returns its drawer. */
export async function openHistory(page: Page): Promise<Locator> {
  const menu = await openSheetMenu(page);
  await menu.getByRole('menuitem', { name: 'History' }).click();
  const history = page.getByRole('dialog', { name: 'History' });
  await expect(history).toBeVisible();
  return history;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
