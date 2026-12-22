import type { Page } from '@playwright/test';
import { HIDDEN_CLASS, HIDDEN_RACE, MIXED_BODIES } from '../../tests-fixtures/dataMirror.ts';
import { PINNED_TAG } from '../fixtures/mirror.ts';
import {
  createBlankCharacter,
  gettingStartedCard,
  gotoRoster,
  gotoRosterSettled,
  keepGettingStarted,
  libraryEntry,
  skipOfflineReadyNotice,
} from '../support/app.ts';
import {
  getCharacter,
  getSetting,
  putCharacterRow,
  putSetting,
  seedVersion6Database,
} from '../support/idb.ts';
import { expect, test } from '../support/test.ts';

/**
 * The free rules are the default (#111): a fresh install shows only the
 * entries an SRD flag marks, all game data is a choice that asks first, a
 * character built on what the free rules leave out opens locked under them,
 * and a device that held the game data before keeps it until its player
 * answers a one-time question. Every test serves the suite's release with a
 * species and a class no flag marks beside its own (`MIXED_BODIES`).
 */

const MIXED_PATHS = Object.keys(MIXED_BODIES);
const FREE_RULES_NOTE = 'Showing the free rules. More in Settings, Game content.';
const LOCKED = /^This character uses content outside the free rules: .+ Nothing is lost\./;
const CHOICE =
  'Cast Guidance now starts with the free rules. This device already has all game data. Keep it, or switch?';

test.beforeEach(async ({ page, mirror }) => {
  await skipOfflineReadyNotice(page);
  mirror.setBodies(() => MIXED_BODIES);
});

/** The library's species list, once the release's own species is listed. */
async function gotoSpecies(page: Page): Promise<void> {
  await page.goto('/library/race');
  await expect(libraryEntry(page, 'Elf')).toBeVisible();
}

/** Settings' Game content segment, by its label. */
const segment = (page: Page, name: 'Free rules' | 'All game data') =>
  page.getByRole('group', { name: 'Game content' }).getByRole('button', { name });

test('a fresh install shows only the free rules, and says where the rest is', async ({ page }) => {
  await gotoRosterSettled(page, MIXED_PATHS);
  await keepGettingStarted(page);
  await gotoRoster(page);
  await expect(gettingStartedCard(page)).toContainText(
    'The app shows the free rules; all game data is in Settings, Game content.',
  );
  // No choice is stored, and none is asked for: a fresh install has nothing to keep.
  expect(await getSetting(page, 'contentScope')).toBeUndefined();
  await expect(page.getByText(CHOICE)).toHaveCount(0);

  await gotoSpecies(page);
  await expect(page.getByText(FREE_RULES_NOTE)).toBeVisible();
  await expect(libraryEntry(page, HIDDEN_RACE)).toHaveCount(0);

  await page.goto('/settings');
  await expect(segment(page, 'Free rules')).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByText('Game content is downloaded to this device. By default the app shows only'),
  ).toBeVisible();
});

test('turning on all game data asks first, then shows more', async ({ page }) => {
  await gotoRosterSettled(page, MIXED_PATHS);
  await page.goto('/settings');
  const confirm = page.getByRole('dialog', { name: 'Turn on all game data?' });

  await segment(page, 'All game data').click();
  await expect(confirm).toContainText('Only turn it on for books you own.');
  await confirm.getByRole('button', { name: 'Not now' }).click();
  await expect(confirm).toBeHidden();
  await expect(segment(page, 'Free rules')).toHaveAttribute('aria-pressed', 'true');
  expect(await getSetting(page, 'contentScope')).toBeUndefined();

  await segment(page, 'All game data').click();
  await confirm.getByRole('button', { name: 'Turn on' }).click();
  await expect(confirm).toBeHidden();
  await expect(segment(page, 'All game data')).toHaveAttribute('aria-pressed', 'true');
  expect(await getSetting(page, 'contentScope')).toMatchObject({ scope: 'full' });

  await gotoSpecies(page);
  await expect(libraryEntry(page, HIDDEN_RACE)).toBeVisible();
  await expect(page.getByText(FREE_RULES_NOTE)).toHaveCount(0);
});

test('switching back to the free rules locks a sheet built on content they leave out', async ({
  page,
}) => {
  await gotoRosterSettled(page, MIXED_PATHS);
  await page.goto('/settings');
  await segment(page, 'All game data').click();
  await page
    .getByRole('dialog', { name: 'Turn on all game data?' })
    .getByRole('button', { name: 'Turn on' })
    .click();
  await expect(segment(page, 'All game data')).toHaveAttribute('aria-pressed', 'true');

  // A character of the class only all game data shows: its sheet opens.
  await gotoRoster(page);
  const id = await createBlankCharacter(page);
  // Off its sheet first, so nothing open there saves over the row.
  await gotoRoster(page);
  const blank = await getCharacter(page, id);
  if (blank === undefined) throw new Error('The blank character was not stored');
  await putCharacterRow(page, {
    ...blank,
    name: 'Tamsin Vale',
    classes: [{ ref: { ...HIDDEN_CLASS }, levels: 1, hp: ['avg'] }],
  });
  await page.goto(`/c/${id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Tamsin Vale' })).toBeVisible();
  await expect(page.getByText(LOCKED)).toHaveCount(0);

  // Back to the free rules: no question, and the sheet opens locked.
  await page.goto('/settings');
  // The control shows the default, Free rules, until the stored choice is
  // read, and a click on the choice it already shows does nothing.
  await expect(segment(page, 'All game data')).toHaveAttribute('aria-pressed', 'true');
  await segment(page, 'Free rules').click();
  await expect(segment(page, 'Free rules')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await gotoRoster(page);
  await expect(page.getByText('Needs all game data')).toBeVisible();
  await page.goto(`/c/${id}`);
  await expect(page.getByText(LOCKED)).toBeVisible();
  // Nothing was lost: the stored character still names its class.
  expect((await getCharacter(page, id))?.classes).toEqual([
    { ref: { ...HIDDEN_CLASS }, levels: 1, hp: ['avg'] },
  ]);

  // The card's own way back asks as Settings does, then opens the sheet.
  await page.getByRole('button', { name: 'Turn on all game data' }).click();
  await page
    .getByRole('dialog', { name: 'Turn on all game data?' })
    .getByRole('button', { name: 'Turn on' })
    .click();
  await expect(page.getByText(LOCKED)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Tamsin Vale' })).toBeVisible();
});

test('a device that held the game data before keeps it until its player answers, once', async ({
  page,
}) => {
  // The database as the last build before the free rules were the default
  // left it, on a device that had chosen a release: the app's next open
  // upgrades it, which keeps all game data and asks.
  await page.goto('/favicon.svg');
  await seedVersion6Database(page, [{ key: 'dataTag', value: PINNED_TAG }]);
  await gotoRosterSettled(page, MIXED_PATHS);

  const choice = page.getByText(CHOICE);
  await expect(choice).toBeVisible();
  expect(await getSetting(page, 'contentScope')).toEqual({ scope: 'full', pending: true });
  // Nothing changes until it is answered, and it asks again on the next launch.
  await gotoSpecies(page);
  await expect(libraryEntry(page, HIDDEN_RACE)).toBeVisible();
  await page.reload();
  await expect(choice).toBeVisible();

  await page.getByRole('button', { name: 'Use the free rules' }).click();
  await expect(choice).toHaveCount(0);
  await expect(libraryEntry(page, HIDDEN_RACE)).toHaveCount(0);
  await expect(page.getByText(FREE_RULES_NOTE)).toBeVisible();
  const stored = await getSetting<Record<string, unknown>>(page, 'contentScope');
  expect(stored?.scope).toBe('srd');
  expect(stored).not.toHaveProperty('pending');

  await page.reload();
  await expect(libraryEntry(page, 'Elf')).toBeVisible();
  await expect(choice).toHaveCount(0);
});

test('keeping all game data answers the question for good', async ({ page }) => {
  await gotoRosterSettled(page, MIXED_PATHS);
  // As the upgrade leaves it (the test above opens a real one).
  await putSettingAndReload(page, { scope: 'full', pending: true });

  const choice = page.getByText(CHOICE);
  await expect(choice).toBeVisible();
  await page.getByRole('button', { name: 'Keep all game data' }).click();
  await expect(choice).toHaveCount(0);
  // Focus goes to the page's heading, since the button that had it is gone.
  await expect(page.getByRole('heading', { level: 1, name: 'Characters' })).toBeFocused();
  const stored = await getSetting<Record<string, unknown>>(page, 'contentScope');
  expect(stored?.scope).toBe('full');
  expect(stored).not.toHaveProperty('pending');

  await gotoSpecies(page);
  await expect(libraryEntry(page, HIDDEN_RACE)).toBeVisible();
  await page.reload();
  await expect(libraryEntry(page, 'Elf')).toBeVisible();
  await expect(choice).toHaveCount(0);
});

/** Store the content scope as another build would have, then load the roster again to read it. */
async function putSettingAndReload(page: Page, value: unknown): Promise<void> {
  await putSetting(page, 'contentScope', value);
  await gotoRoster(page);
}
