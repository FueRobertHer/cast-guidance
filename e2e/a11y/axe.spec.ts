import { devices, type Locator, type Page } from '@playwright/test';
import { HIDDEN_CLASS, MIXED_BODIES, VALID_BODIES } from '../../tests-fixtures/dataMirror.ts';
import { casterFile } from '../fixtures/caster.ts';
import { jsonFile } from '../fixtures/characterFile.ts';
import { MIRROR_PATHS, NEXT_TAG, PINNED_TAG, withNextRelease } from '../fixtures/mirror.ts';
import { pickOneClericFile } from '../fixtures/pickOneCleric.ts';
import {
  animationsSettled,
  answerImportPreview,
  createBlankCharacter,
  dataFailureBanner,
  dataUpdateToast,
  editLink,
  exportCharacter,
  gettingStartedDismiss,
  gotoRoster,
  gotoRosterSettled,
  gotoSheetTab,
  handleOverlays,
  importCharacterFile,
  importHomebrewFile,
  importPreview,
  offlineReadyNotice,
  onScreen,
  openCharacterActions,
  openHistory,
  openImportSheet,
  openNewCharacter,
  openSheetMenu,
  renameCharacter,
  SHEET_PAGES,
  type SheetPage,
  settingsValue,
  skipOfflineReadyNotice,
} from '../support/app.ts';
import { getCharacter, putCharacterRow, putSetting } from '../support/idb.ts';
import { triggerSwUpdate, waitForSwControl } from '../support/sw.ts';
import { expect, test } from '../support/test.ts';
import { SCAN_THEMES, scanState } from './scan.ts';

/**
 * The axe gate (A11Y-003): every main route, and the dialogs, drawers, banners
 * and toasts that open over them, each scanned as a named state and held to
 * `axe-baseline.json` (see `scan.ts` for the policy, and docs/a11y-audit.md).
 *
 * Each state is scanned only once it is settled, so the counts are the same
 * every run: the data install done, the one-time offline notice kept away
 * (it has a state of its own), the overlay open and its slide-in finished.
 * The viewport is the project's fixed phone; a few states are scanned again
 * at a desktop size, where the layout changes.
 */

/*
 * A test here walks through up to seven states, each with a full axe pass
 * (about a second at rest) in every theme of `SCAN_THEMES`, so the busiest
 * ones take 15 s a theme on an idle machine and twice that on a loaded one:
 * one ran past the suite's 30 s on a box busy with another run. They get 30 s
 * a theme, which is headroom, not a retry. It was a flat 60 s for two themes;
 * at five, the drawers test took 57 s on a CI runner and then ran past it.
 */
test.describe.configure({ timeout: 30_000 * SCAN_THEMES.length });

const NAME = 'Brin Ashdown';

/** Waits for a dialog to be open and done animating. */
async function opened(page: Page, dialog: Locator): Promise<void> {
  await expect(dialog).toBeVisible();
  await animationsSettled(page);
}

/** Closes the top dialog with Escape and waits for it to go. */
async function closeWithEscape(page: Page, dialog: Locator): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/** Opens a page by URL and waits for its main heading. */
async function gotoHeading(page: Page, url: string, heading: string | RegExp): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await animationsSettled(page);
}

/**
 * Stores the caster (fixtures/caster.ts), knowing Fireball, built on a blank
 * character, and returns its id.
 */
async function importCaster(page: Page, { filled = false, backpack = 0 } = {}): Promise<string> {
  const blank = await getCharacter(page, await createBlankCharacter(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'axe-caster';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', {
    known: [{ name: 'Fireball', source: 'PHB' }],
    filled,
    backpack,
  });
  await gotoRoster(page);
  await importCharacterFile(page, file);
  await answerImportPreview(page, previewTitle);
  return id;
}

/** Opens Fireball's rules text from the caster's Play tab and waits for it. */
async function openFireball(page: Page, id: string): Promise<Locator> {
  await gotoSheetTab(page, id, 'Play');
  await page.getByRole('button', { name: 'Fireball', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Fireball' });
  await opened(page, sheet);
  return sheet;
}

/** One homebrew collection holding one spell, as a file to import. */
const HOMEBREW = jsonFile('axe-brew.json', {
  _meta: {
    sources: [{ json: 'AXE', abbreviation: 'AXE', full: 'Axe Test Brew', version: '1.0.0' }],
  },
  spell: [
    {
      name: 'Test Bolt',
      source: 'AXE',
      level: 1,
      school: 'V',
      time: [{ number: 1, unit: 'action' }],
      range: { type: 'point', distance: { type: 'feet', amount: 60 } },
      components: { v: true },
      duration: [{ type: 'instant' }],
      entries: ['A bolt of test energy.'],
    },
  ],
});

test.describe('axe: pages and overlays', () => {
  test.beforeEach(async ({ page }) => {
    await skipOfflineReadyNotice(page);
  });

  test('roster: empty, with a character, and its dialogs', async ({ page }) => {
    // The empty roster is drawn with its getting-started card, so keep it.
    await page.removeLocatorHandler(gettingStartedDismiss(page));
    await gotoRosterSettled(page);
    await expect(gettingStartedDismiss(page)).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'roster-empty');

    await gettingStartedDismiss(page).click();
    await createBlankCharacter(page);
    await gotoRoster(page);
    await renameCharacter(page, 'New hero', NAME);
    await animationsSettled(page);
    await scanState(page, 'roster');

    // New character's choice: the guided wizard or a blank sheet.
    const create = await openNewCharacter(page);
    await opened(page, create);
    await scanState(page, 'roster-new-character');
    await closeWithEscape(page, create);

    const actions = await openCharacterActions(page, NAME);
    await animationsSettled(page);
    await scanState(page, 'roster-actions');

    await actions.getByRole('button', { name: 'Rename' }).click();
    const rename = page.getByRole('dialog', { name: 'Rename hero' });
    await opened(page, rename);
    await scanState(page, 'rename-dialog');
    await closeWithEscape(page, rename);

    const again = await openCharacterActions(page, NAME);
    await again.getByRole('button', { name: 'Delete' }).click();
    const confirm = page.getByRole('dialog', { name: `Delete ${NAME}?` });
    await opened(page, confirm);
    await scanState(page, 'delete-confirm');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();

    // Importing a character file opens its preview first (IMP-002).
    const { json } = await exportCharacter(page, NAME);
    await importCharacterFile(page, jsonFile('brin.json', json));
    const preview = importPreview(page, `Import ${NAME}?`);
    await opened(page, preview);
    await scanState(page, 'character-import-preview');
    await answerImportPreview(page, `Import ${NAME}?`, 'Cancel');
  });

  test('character sheet: every tab', async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);

    for (const tab of Object.keys(SHEET_PAGES) as SheetPage[]) {
      await gotoSheetTab(page, id, tab);
      await animationsSettled(page);
      await scanState(page, `sheet-${tab.toLowerCase()}`);
    }
  });

  test('character sheet: locked, built on content the free rules leave out', async ({
    page,
    mirror,
  }) => {
    // The release with a class no SRD flag marks beside its own (the caster's
    // classes are homebrew, which the free rules never hide). The free rules
    // are the default, so they hide that class: a character built on it opens
    // to the locked card, and the roster card says so.
    mirror.setBodies(() => MIXED_BODIES);
    await gotoRosterSettled(page, Object.keys(MIXED_BODIES));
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
    await expect(
      page.getByText(/^This character uses content outside the free rules: .+ Nothing is lost\./),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Turn on all game data' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-locked');

    await gotoRoster(page);
    await expect(page.getByText('Needs all game data')).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'roster-locked');
  });

  test('character sheet: the header, with choices to make and its menu open', async ({ page }) => {
    await gotoRosterSettled(page);
    // The filled caster still has its class skills to pick.
    const id = await importCaster(page, { filled: true });

    await gotoSheetTab(page, id, 'Play');
    await expect(editLink(page)).toHaveAccessibleName(
      /^Edit character, [1-9]\d* choices? to make$/,
    );
    await animationsSettled(page);
    await scanState(page, 'sheet-header-edit-count');

    const menu = await openSheetMenu(page);
    await expect(menu.getByRole('menuitem', { name: 'History' })).toBeFocused();
    await animationsSettled(page);
    await scanState(page, 'sheet-header-menu');
    // On Play the menu holds the saving throws' checkbox, set apart above
    // Delete: on, the strip shows under the stat strip.
    await menu.getByRole('menuitemcheckbox', { name: 'Saving throws on Play' }).click();
    await expect(menu).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Saving throws' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-play-saves');
  });

  test("character sheet: the condition strip, its picker and a condition's rules", async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);

    await gotoSheetTab(page, id, 'Play');
    await page.getByRole('button', { name: 'Add an effect', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Effects' });
    await opened(page, picker);
    await picker.getByRole('button', { name: 'Poisoned', exact: true }).click();
    await picker.getByRole('button', { name: 'Increase exhaustion' }).click();
    await expect(picker.getByRole('button', { name: 'Poisoned', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await scanState(page, 'condition-picker');
    await closeWithEscape(page, picker);

    const strip = page.getByRole('list', { name: 'Active effects' });
    await expect(strip.getByRole('button', { name: 'Exhausted 1' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-conditions');

    await strip.getByRole('button', { name: 'Poisoned', exact: true }).click();
    const rules = page.getByRole('dialog', { name: 'Poisoned' });
    await opened(page, rules);
    await scanState(page, 'condition-info-sheet');

    // Switched off, it stays on the strip, marked off.
    await rules.getByRole('button', { name: /^Apply its effects/ }).click();
    await expect(rules.getByRole('button', { name: /^Apply its effects/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await closeWithEscape(page, rules);
    await expect(strip.getByRole('button', { name: 'Poisoned off' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-conditions-effects-off');

    // The picker again, led by On you now. An effect landed from the search
    // joins it, as the sheet's main view comes back; then one chip ended,
    // struck through with its Put back, beside those still on.
    await page.getByRole('button', { name: 'Add an effect', exact: true }).click();
    await opened(page, picker);
    const onNow = picker.getByRole('list', { name: 'On you now' });
    await picker.getByRole('searchbox', { name: 'Search effects' }).fill('haste');
    await picker
      .getByRole('list', { name: 'Effects found' })
      .getByRole('button', { name: /^Haste\b/ })
      .click();
    await picker.getByRole('button', { name: /^Add to / }).click();
    await expect(onNow.getByRole('button', { name: 'Remove Haste' })).toBeVisible();
    await onNow.getByRole('button', { name: 'Remove Poisoned' }).click();
    await expect(onNow.getByRole('button', { name: 'Put back Poisoned' })).toBeVisible();
    await expect(onNow.getByRole('button', { name: 'Remove Exhaustion' })).toBeVisible();
    await scanState(page, 'condition-picker-on-you-now');

    // The tab's whole list, on its Browse page.
    await picker.getByRole('button', { name: /^Browse all \d+$/ }).click();
    await expect(picker.getByText(/^\d+ here\. Search finds the rest\.$/)).toBeVisible();
    await scanState(page, 'condition-picker-browse');
    await closeWithEscape(page, picker);
  });

  test('character sheet: condition cues where the rolls they change start', async ({ page }) => {
    await gotoRosterSettled(page);
    // The filled caster has a sword and a spell attack beside the unarmed strike.
    const id = await importCaster(page, { filled: true });

    await gotoSheetTab(page, id, 'Play');
    await page.getByRole('button', { name: 'Add an effect', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Effects' });
    await opened(page, picker);
    for (const name of ['Poisoned', 'Prone', 'Restrained']) {
      const toggle = picker.getByRole('button', { name, exact: true });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }
    await closeWithEscape(page, picker);

    // Attack and initiative cues, attacks against the character, and speed 0.
    await expect(page.getByRole('list', { name: 'Attacks against you' })).toBeVisible();
    // The attack cue again over the spells with attack rolls.
    await expect(page.getByText('Spell attacks', { exact: true })).toBeVisible();
    const ignoreAttacks = page.getByRole('button', {
      name: 'Ignore once: your next attack roll without these effects',
    });
    // Over the attack list and over the spells: one override for both.
    await expect(ignoreAttacks).toHaveCount(2);
    await ignoreAttacks.first().click();
    await expect(ignoreAttacks.last()).toHaveAttribute('aria-pressed', 'true');
    await animationsSettled(page);
    await scanState(page, 'sheet-play-condition-cues');

    // Scrolled past the HP card, the HP button leads the condition strip,
    // here with temporary hit points in it too.
    await page.getByRole('button', { name: 'Temp HP', exact: true }).click();
    const hpSheet = page.getByRole('dialog', { name: 'Hit points' });
    await opened(page, hpSheet);
    await hpSheet
      .getByRole('group', { name: 'Keypad' })
      .getByRole('button', { name: '5', exact: true })
      .click();
    await hpSheet.getByRole('button', { name: 'Set temp HP to 5' }).click();
    await expect(hpSheet).toBeHidden();
    await page.getByRole('button', { name: 'Long rest', exact: true }).scrollIntoViewIfNeeded();
    await expect(
      page.getByRole('button', { name: /^HP \d+ of \d+, plus 5 temporary/ }),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-play-scrolled');

    await gotoSheetTab(page, id, 'Stats');
    await expect(page.getByText('Disadvantage on DEX saves: Restrained')).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-stats-condition-cues');

    // A cued roll waits in the roll prompt, then lands (the check tapped
    // again), as the dice tray's history keeps it.
    const strCheck = page.getByRole('button', { name: /^Roll STR check/ });
    await strCheck.click();
    await expect(page.getByRole('group', { name: 'STR check, choose and roll' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'roll-prompt');
    await strCheck.click();
    await page.getByRole('button', { name: 'Dice tray' }).click();
    const dice = page.getByRole('dialog', { name: 'Dice' });
    await opened(page, dice);
    // The caster carries a level of exhaustion, which counts on checks too.
    await expect(dice.getByText('Disadvantage: Exhaustion 1, Poisoned')).toBeVisible();
    await scanState(page, 'dice-tray-roll-cue');
    await closeWithEscape(page, dice);
  });

  test('character sheet: its drawers and info sheets', async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);

    await gotoSheetTab(page, id, 'Play');
    // The HP card's one-time tip, shown until it is dismissed or the number
    // it explains is tapped.
    await expect(page.getByText('Tap the number to type an exact amount.')).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-play-hp-tip');

    // The HP sheet, with an amount keyed and its confirm ready to run.
    await page.getByRole('button', { name: 'Damage', exact: true }).click();
    const hpSheet = page.getByRole('dialog', { name: 'Hit points' });
    await opened(page, hpSheet);
    await hpSheet
      .getByRole('group', { name: 'Add to the amount' })
      .getByRole('button', { name: '+5', exact: true })
      .click();
    await expect(hpSheet.getByRole('button', { name: 'Take 5 damage' })).toBeVisible();
    await scanState(page, 'hp-sheet');
    await closeWithEscape(page, hpSheet);

    await page.getByRole('button', { name: 'Dice tray' }).click();
    const dice = page.getByRole('dialog', { name: 'Dice' });
    await opened(page, dice);
    await scanState(page, 'dice-tray');
    // Two rolls, then the toast of the last opens the tray on History: every
    // roll, each with its remove button, and clear all.
    await dice.getByRole('button', { name: 'd20', exact: true }).click();
    await dice.getByRole('button', { name: 'd8', exact: true }).click();
    await closeWithEscape(page, dice);
    await page.getByRole('button', { name: /^d8: \d+\. .*Open roll history$/ }).click();
    await opened(page, dice);
    await expect(dice.getByRole('button', { name: 'History', pressed: true })).toBeVisible();
    await expect(dice.getByRole('button', { name: /^Remove d20 roll/ })).toBeVisible();
    await scanState(page, 'dice-tray-history');
    await closeWithEscape(page, dice);

    const history = await openHistory(page);
    await opened(page, history);
    await scanState(page, 'history-drawer');
    await closeWithEscape(page, history);

    // A number's breakdown, the sheet's most common info sheet.
    await gotoSheetTab(page, id, 'Stats');
    await page.getByRole('button', { name: /^STR score \d+.*: breakdown$/ }).click();
    const breakdown = page.getByRole('dialog', { name: 'STR score' });
    await opened(page, breakdown);
    await scanState(page, 'breakdown-sheet');
    await closeWithEscape(page, breakdown);

    // An entity's full description, from an option card on Build.
    await gotoSheetTab(page, id, 'Build');
    await page.getByRole('button', { name: 'Fighter details' }).click();
    const info = page.getByRole('dialog', { name: 'Fighter' });
    await opened(page, info);
    await scanState(page, 'entity-info-sheet');
    await closeWithEscape(page, info);
  });

  test("Build's picker for a pick-one class feature, and a branch's rules text", async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'axe-pick-one';
    const { file, previewTitle } = pickOneClericFile(blank, id, 'Oren Vale');
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);

    await gotoSheetTab(page, id, 'Build');
    const picker = page.getByRole('group', { name: 'Level 7: Blessed Strikes' });
    await expect(picker.getByRole('button', { name: /^Divine Strike Once/ })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'build-feature-choice');

    await picker.getByRole('button', { name: 'Divine Strike details' }).click();
    const info = page.getByRole('dialog', { name: 'Divine Strike' });
    await opened(page, info);
    await scanState(page, 'feature-option-info-sheet');
    await closeWithEscape(page, info);
  });

  test("a caster's spell list and a spell's rules text", async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await importCaster(page);

    await gotoSheetTab(page, id, 'Spells');
    await expect(page.getByRole('button', { name: 'Fireball', exact: true })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-spells-caster');

    // Choosing spells, the tab's other view: the class lists and their chips.
    await page.getByRole('button', { name: 'Choose spells' }).click();
    await expect(page.getByRole('switch', { name: 'Learn Fireball' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-spells-choose');

    const sheet = await openFireball(page, id);
    await expect(sheet.getByText('Level:', { exact: true })).toBeVisible();
    await scanState(page, 'spell-info-sheet');
  });

  test('a caster at 0 HP, and its Items, Features and Build tabs', async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await importCaster(page, { filled: true, backpack: 1 });

    // 0 HP on Play reveals the death save row; one success and one fail marked
    // so both filled and empty pips are scanned alongside Roll save.
    await gotoSheetTab(page, id, 'Play');
    await page.getByRole('button', { name: 'Damage', exact: true }).click();
    const hpSheet = page.getByRole('dialog', { name: 'Hit points' });
    await opened(page, hpSheet);
    const keypad = hpSheet.getByRole('group', { name: 'Keypad' });
    for (let i = 0; i < 3; i++)
      await keypad.getByRole('button', { name: '9', exact: true }).click();
    await hpSheet.getByRole('button', { name: 'Take 999 damage' }).click();
    await expect(hpSheet).toBeHidden();
    await page.getByRole('button', { name: 'Death save success 1', exact: true }).click();
    await page.getByRole('button', { name: 'Death save fail 1', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Roll save', exact: true })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-play-death-saves');

    await gotoSheetTab(page, id, 'Items');
    await expect(page.getByRole('button', { name: 'Sunforged Longsword' }).first()).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-items-caster');

    await gotoSheetTab(page, id, 'Features');
    const fontOfMagic = page.locator('summary', { hasText: 'Font of Magic' });
    await expect(fontOfMagic).toBeVisible();
    await fontOfMagic.click();
    await expect(page.getByText('A pool of sorcery points.')).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-features-caster');

    await gotoSheetTab(page, id, 'Build');
    await expect(page.getByRole('button', { name: 'Remove a Sorcerer level' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'sheet-build-caster');
  });

  test("a spell's rules text when the spell files failed to download", async ({ page, mirror }) => {
    mirror.setFail((_tag, path) => (path.startsWith('spells/spells-') ? 500 : undefined));
    await gotoRoster(page);
    await expect(dataFailureBanner(page, 'Game data download failed')).toBeVisible();
    const id = await importCaster(page);
    // Inside the modal the banner is hidden, so the sheet's panel is the alert.
    const sheet = await openFireball(page, id);
    await expect(
      sheet
        .getByRole('alert')
        .filter({ hasText: "This spell's description couldn't be downloaded" }),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'spell-pack-problem');
  });

  test('library: index, a list, a detail page and search results', async ({ page }) => {
    await gotoRosterSettled(page);
    await gotoHeading(page, '/library', 'Library');
    await scanState(page, 'library');

    await gotoHeading(page, '/library/spell', 'Spells');
    await expect(page.getByRole('link', { name: /Fireball/ })).toBeVisible();
    await scanState(page, 'library-spells');

    await page.getByRole('link', { name: /Fireball/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fireball' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'library-detail');

    await gotoHeading(page, '/library', 'Library');
    await page.getByLabel('Search everything').fill('fire');
    await expect(page.getByRole('link', { name: /Fireball/ })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'library-search');
  });

  test('workshop: an import, a collection of yours, its prompts and a missing one', async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    // A file is read in the Import sheet, then previewed before anything is
    // written (IMP-002).
    await opened(page, await openImportSheet(page));
    await scanState(page, 'workshop-import');
    await importHomebrewFile(page, HOMEBREW);
    const preview = importPreview(page, 'Import "axe-brew.json"?');
    await opened(page, preview);
    await scanState(page, 'workshop-import-preview');
    await answerImportPreview(page, 'Import "axe-brew.json"?');
    await expect(page.getByText(/^Imported "axe-brew\.json"/).and(onScreen(page))).toBeVisible();

    await page.getByRole('link', { name: /^Axe Test Brew\s*,/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Axe Test Brew' })).toBeVisible();
    await page.getByRole('button', { name: 'Delete this collection' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete Axe Test Brew?' });
    await opened(page, confirm);
    await scanState(page, 'workshop-collection-delete-confirm');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();

    // The editor, just saved, with a card for the sheet: its fields, the
    // card's boxes and the Saved line with its Undo.
    await page.goto('/workshop/new/feat');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Fire Gift');
    await page.getByRole('button', { name: 'Speed', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Remove .* to your Speed$/ })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL(/\/workshop\/edit\/feat\//);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
    // Scanned once the save's toast has gone (scanState), the Saved line staying.
    const toast = page.getByTestId('notice-toast').getByText('Saved Fire Gift', { exact: true });
    await expect(toast).toBeVisible();
    await expect(toast).toBeHidden({ timeout: 15_000 });
    await animationsSettled(page);
    await scanState(page, 'workshop-editor');

    // Something made there lands in a collection of the player's own, whose
    // page lists it to open, rename or delete.
    await gotoHeading(page, '/workshop?shelf=collections', 'Workshop');
    await page.getByRole('link', { name: /^My homebrew\s*,/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'My homebrew' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Fire Gift\s*,/ })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-collection-mine');

    await page.getByRole('button', { name: 'More for Fire Gift' }).click();
    await page
      .getByRole('dialog', { name: 'Fire Gift' })
      .getByRole('button', { name: 'Rename' })
      .click();
    const named = page.getByRole('dialog', { name: 'Rename Fire Gift' });
    await opened(page, named);
    await scanState(page, 'text-prompt');
    // A prompt has no Cancel: it is dismissed, which renames nothing.
    await page.keyboard.press('Escape');
    await expect(named).toBeHidden();

    await page.goto('/workshop/collection/no-such-file');
    await expect(
      page.getByText('This collection is no longer on this device.').and(onScreen(page)),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-collection-missing');
  });

  test('workshop: a class editor, on its Table', async ({ page }) => {
    await gotoRosterSettled(page);
    // Built unlike the feat editor: a switch between the class's parts, and
    // its levels as a list of rows that open in place, the first one open.
    await page.goto('/workshop/new/class');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Axe Warden');
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Table', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const levels = page.getByRole('list', { name: /by level$/ });
    await expect(levels).toBeVisible();
    await expect(levels.getByRole('button', { name: /^Level 1\b/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await animationsSettled(page);
    await scanState(page, 'workshop-editor-class-table');
  });

  test('workshop: its home and shelves, search, a collection and the rules', async ({ page }) => {
    await gotoRosterSettled(page);
    await gotoHeading(page, '/workshop', 'Workshop');
    await expect(page.getByRole('heading', { level: 2, name: 'Make it yours' })).toBeVisible();
    await scanState(page, 'workshop-empty');

    // Something of the player's own, and an imported collection beside it.
    await page.getByRole('link', { name: 'Make your own', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Make your own' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-make');
    await page.getByRole('link', { name: 'Feats', exact: true }).click();
    await page.getByRole('link', { name: 'From nothing', exact: true }).click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Fire Gift');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL(/\/workshop\/edit\/feat\//);
    await importHomebrewFile(page, HOMEBREW);
    await answerImportPreview(page, 'Import "axe-brew.json"?');

    await gotoHeading(page, '/workshop', 'Workshop');
    await expect(page.getByRole('link', { name: /^Fire Gift/ })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop');

    const shelf = (name: string) =>
      page.getByRole('group', { name: 'Shelf' }).getByRole('button', { name, exact: true });
    await shelf('Collections').click();
    const brew = page.getByRole('link', { name: /^Axe Test Brew\s*,/ });
    await expect(brew).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-collections');

    await brew.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Axe Test Brew' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-collection');

    await page.goBack();
    await shelf('Rules').click();
    const crit = page.getByRole('link', { name: /^Critical hits/ });
    await expect(crit).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-rules');

    await crit.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rules' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-rules-page');

    // Theirs first, then the books.
    await gotoHeading(page, '/workshop', 'Workshop');
    await page.getByRole('searchbox', { name: /^Search your content/ }).fill('fire');
    await expect(page.getByRole('region', { name: 'Yours' })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'In the books' }).getByRole('link', { name: /^Fireball/ }),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'workshop-search');
  });

  test('settings, the creator and the not-found page', async ({ page }) => {
    await gotoRosterSettled(page);
    await gotoHeading(page, '/settings', 'Settings');
    await expect(settingsValue(page, 'Offline compendium')).toHaveText('Ready');
    await scanState(page, 'settings');

    // Opened as the roster's checklist opens it, with its longer text showing.
    await gotoHeading(page, '/settings#storage-details', 'Settings');
    await expect(page.getByText(/Safari can clear a site’s data/)).toBeVisible();
    await scanState(page, 'settings-storage-details');

    // The theme editor, every group open, with a token set by hand and one following it.
    await gotoHeading(page, '/settings/theme', 'Make a theme');
    for (const group of [
      'Page and surfaces',
      'Text',
      'Actions and roles',
      'Conditions',
      'Type',
      'Shape',
      'Shadows',
      'Icons',
    ]) {
      await page.locator('summary').getByText(group, { exact: true }).click();
    }
    const hex = page.locator('[data-token-row="brand"]').getByRole('textbox', { name: /hex code/ });
    await hex.fill('#5ee0c8');
    await hex.press('Enter');
    await expect(page.locator('[data-token-row="brand-hover"]')).toContainText('Follows Action');
    await scanState(page, 'theme-editor');

    await gotoHeading(page, '/create', /.+/);
    await scanState(page, 'creator');

    await gotoHeading(page, '/no-such-page', 'Page not found');
    await scanState(page, 'not-found');
  });

  test('the creator: class, species, abilities and background', async ({ page }) => {
    await gotoRosterSettled(page);
    await gotoHeading(page, '/create', 'Basics');
    await page.getByRole('textbox', { name: 'Character name' }).fill(NAME);

    await page.getByRole('button', { name: 'Next: Class' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Class' })).toBeVisible();
    await page.getByRole('button', { name: 'Fighter', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Increase level' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-class');

    await page.getByRole('button', { name: 'Next: Species / Race' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Species / Race' })).toBeVisible();
    await page.getByRole('button', { name: 'Elf', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Change species' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-species');

    await page.getByRole('button', { name: 'Next: Abilities' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Abilities' })).toBeVisible();
    await page
      .getByRole('button', { name: 'Auto-assign the standard array for a Fighter' })
      .click();
    await expect(page.getByText('Standard array: each value used once')).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-abilities');

    await page.getByRole('button', { name: 'Point buy', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Increase STR' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-abilities-pointbuy');

    await page.getByRole('button', { name: 'Next: Background' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Background' })).toBeVisible();
    await page.getByRole('button', { name: 'Acolyte', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Change background' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-background');
  });

  test('the creator: equipment, spells, choices and review', async ({ page, mirror }) => {
    // Give the fixture Fighter starting equipment and a weapon slot so the
    // Equipment step draws its wealth toggle, bundle cards, slot select and summary.
    const creatorBodies = {
      ...VALID_BODIES,
      'class/class-fighter.json': {
        class: [
          {
            name: 'Fighter',
            source: 'PHB',
            srd: true,
            hd: { number: 1, faces: 10 },
            startingEquipment: {
              goldAlternative: '{@dice 5d4} × 10 gp',
              defaultData: [
                {
                  a: [{ item: 'club|phb' }],
                  b: [{ equipmentType: 'weaponSimple' }],
                },
              ],
            },
          },
        ],
      },
      'items-base.json': {
        baseitem: [{ name: 'Club', source: 'PHB', srd: true, type: 'M', weaponCategory: 'simple' }],
      },
    };
    mirror.setBodies(() => creatorBodies);
    await gotoRosterSettled(page, Object.keys(creatorBodies));

    await gotoHeading(page, '/create', 'Basics');
    await page.getByRole('textbox', { name: 'Character name' }).fill(NAME);
    await page.getByRole('button', { name: 'Next: Class' }).click();
    await page.getByRole('button', { name: 'Fighter', exact: true }).click();
    await page.getByRole('button', { name: 'Next: Species / Race' }).click();
    await page.getByRole('button', { name: 'Elf', exact: true }).click();
    await page.getByRole('button', { name: 'Next: Abilities' }).click();
    await page
      .getByRole('button', { name: 'Auto-assign the standard array for a Fighter' })
      .click();
    await page.getByRole('button', { name: 'Next: Background' }).click();
    await page.getByRole('button', { name: 'Acolyte', exact: true }).click();

    await page.getByRole('button', { name: 'Next: Equipment' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Equipment' })).toBeVisible();
    await page.getByRole('button', { name: '(B) any simple weapon' }).click();
    const weaponSlot = page.getByLabel('any simple weapon: pick one');
    await weaponSlot.selectOption('club|phb');
    await expect(weaponSlot).toHaveValue('club|phb');
    await expect(page.getByText("You'll start with")).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-equipment');

    await page.getByRole('button', { name: 'Next: Spells' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Spells' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-spells');

    await page.getByRole('button', { name: 'Next: Choices' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Choices' })).toBeVisible();
    await expect(page.getByText(/^Nothing else to decide here/)).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-choices');

    await page.getByRole('button', { name: 'Next: Review' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Create character/ })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'creator-review');
  });
});

test.describe('axe: banners and toasts', () => {
  test('the one-time "Ready to use offline" notice', async ({ page }) => {
    await page.removeLocatorHandler(offlineReadyNotice(page));
    // On a fresh device it is only said away from the getting-started card.
    await page.goto('/settings');
    await expect(offlineReadyNotice(page)).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'toast-offline-ready');
  });

  test('the data download banner, and its failure', async ({ page, mirror }) => {
    await skipOfflineReadyNotice(page);
    const last = MIRROR_PATHS.at(-1) as string;
    mirror.setHold((_tag, path) => path === last);
    await gotoRoster(page);
    await expect(page.getByRole('progressbar', { name: 'Downloading game data' })).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-data-download');

    mirror.setFail((_tag, path) => (path === last ? 503 : undefined));
    mirror.releaseHeld();
    const failed = page.getByRole('alert').filter({ hasText: 'Game data download failed' });
    await expect(failed).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-data-error');
  });

  test('the one-time question of a device that held all game data', async ({ page }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    // As the version 7 upgrade leaves a device that held the game data before
    // the free rules were the default; a load reads it.
    await putSetting(page, 'contentScope', { scope: 'full', pending: true });
    await gotoRoster(page);
    await expect(page.getByText(/^Cast Guidance now starts with the free rules\./)).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-free-rules-choice');
  });

  test('the "Game data ... available" toast', async ({ page, mirror }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    // A newer release appears, and the remembered list is out of date, so
    // the next boot asks for it and offers the update.
    mirror.setTags([NEXT_TAG, PINNED_TAG]);
    await putSetting(page, 'dataTagList', { tags: [PINNED_TAG], checkedAt: 0 });
    await page.reload();
    await expect(dataUpdateToast(page, NEXT_TAG)).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'toast-data-update');
  });

  test('a failed data update, in Settings and in the banner', async ({ page, mirror }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    await gotoHeading(page, '/settings', 'Settings');
    mirror.setTags([NEXT_TAG, PINNED_TAG]);
    mirror.setBodies(withNextRelease);
    // The last file the install fetches, so everything else is staged first.
    mirror.setFail((tag, path) =>
      tag === NEXT_TAG && path === 'spells/spells-phb.json' ? 500 : undefined,
    );
    // A confirm that is not destructive, so its button is the red fill.
    await page.getByRole('button', { name: 'Check for data updates' }).click();
    await page.getByLabel('Switch version').selectOption(NEXT_TAG);
    const confirm = page.getByRole('dialog', { name: `Install data version ${NEXT_TAG}?` });
    await opened(page, confirm);
    await scanState(page, 'plain-confirm');
    await confirm.getByRole('button', { name: 'Install' }).click();
    await expect(confirm).toBeHidden();
    await expect(dataFailureBanner(page, `Update to ${NEXT_TAG} failed`)).toBeVisible();
    await expect(page.getByRole('main').getByText(/^Update failed:/)).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'settings-update-failed');
  });

  test('the long rest sheet, a rule over it, and the banner for a save that failed', async ({
    page,
  }) => {
    await skipOfflineReadyNotice(page);
    // Character writes fail on demand, as a full disk would refuse them.
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args) {
        if ((window as { failSaves?: boolean }).failSaves === true && this.name === 'characters') {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        }
        return put.apply(this, args);
      };
    });
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);
    await gotoSheetTab(page, id, 'Play');

    // The long rest's sheet, with no effects in play, and a rule's sheet over it.
    await page.getByRole('button', { name: 'Long rest', exact: true }).click();
    const rest = page.getByRole('dialog', { name: 'Long rest', exact: true });
    await opened(page, rest);
    await scanState(page, 'long-rest-sheet');
    await rest.getByRole('button', { name: /^Long rest HP:/ }).click();
    const rule = page.getByRole('dialog', { name: 'HP on a long rest' });
    await opened(page, rule);
    await scanState(page, 'long-rest-rule-sheet');
    await closeWithEscape(page, rule);
    await closeWithEscape(page, rest);

    await page.evaluate(() => {
      (window as { failSaves?: boolean }).failSaves = true;
    });
    await page.getByRole('button', { name: 'Inspiration' }).click();
    const failed = page.getByRole('alert').filter({ hasText: 'could not be saved' });
    await expect(failed).toBeVisible();
    // The banner heads the page, and Long rest, at the page's end, scrolled it
    // off: bring it back, so the scan sees what its name says.
    await failed.scrollIntoViewIfNeeded();
    await animationsSettled(page);
    await scanState(page, 'banner-save-error');
  });

  test('the banner for a save another tab got ahead of', async ({ page }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);
    await gotoSheetTab(page, id, 'Play');
    await expect(page.getByRole('banner').locator('[data-save-indicator]')).not.toHaveText(
      /Unsaved|Saving/,
    );
    // Another tab's save (REL-007): a new name under a revision of its own,
    // written raw so this tab does not refresh from it first.
    const stored = await getCharacter(page, id);
    if (stored === undefined) throw new Error('The character was not stored');
    await putCharacterRow(page, { ...stored, name: 'Renamed elsewhere', revision: 'other-tab' });
    await page.getByRole('button', { name: 'Inspiration' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'changed in another tab' }),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-save-conflict');
  });

  test('the banner for a database another tab deleted', async ({ page }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);
    await gotoSheetTab(page, id, 'Play');
    // What clearing site data from another tab does: the app's connection
    // gets a versionchange, closes, and this tab stops saving.
    await page.evaluate(() => {
      indexedDB.deleteDatabase('cast-guidance');
    });
    await expect(
      page.getByRole('status').filter({ hasText: 'saved data was cleared' }),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-db-closed');
  });

  test('the data banner rollback notice', async ({ page }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    await putSetting(page, 'dataTagRejected', { tag: NEXT_TAG, dismissed: false });
    await gotoRoster(page);
    await expect(
      page
        .getByText(`Game data ${NEXT_TAG} could not start, so the app went back to ${PINNED_TAG}.`)
        .and(onScreen(page)),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-data-rollback');
  });

  test('the database banner when superseded or stale', async ({ page }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);
    await gotoSheetTab(page, id, 'Play');
    // Another tab opens a newer schema version: this tab closes its connection
    // and shows the superseded wording. Dexie stores its version times ten.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const probe = indexedDB.open('cast-guidance');
          probe.onerror = () => reject(probe.error);
          probe.onsuccess = () => {
            const next = probe.result.version + 10;
            probe.result.close();
            const upgrade = indexedDB.open('cast-guidance', next);
            upgrade.onerror = () => reject(upgrade.error);
            upgrade.onsuccess = () => {
              upgrade.result.close();
              resolve();
            };
          };
        }),
    );
    await expect(
      page.getByRole('status').filter({ hasText: 'A newer version of the app opened' }),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-db-superseded');

    // A fresh load against that newer database finds the schema ahead on its
    // first open and shows the stale wording.
    await gotoRoster(page);
    await expect(
      page.getByRole('status').filter({ hasText: 'older than your saved data' }),
    ).toBeVisible();
    await animationsSettled(page);
    await scanState(page, 'banner-db-stale');
  });

  test('the sheet warning when the character is open in another tab', async ({ page }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);
    await gotoSheetTab(page, id, 'Play');
    const other = await page.context().newPage();
    try {
      await skipOfflineReadyNotice(other);
      await handleOverlays(other);
      await gotoSheetTab(other, id, 'Build');
      await expect(page.getByText('open in another tab').and(onScreen(page))).toBeVisible();
      await animationsSettled(page);
      await scanState(page, 'sheet-open-elsewhere');
    } finally {
      await other.close();
    }
  });

  test.describe(() => {
    // A new build is deployed on a server of this test's own (swVariants.ts).
    test.use({ privateServer: true });

    test('the "A new version of the app is ready." toast', async ({ page, server }) => {
      await skipOfflineReadyNotice(page);
      await gotoRosterSettled(page);
      await waitForSwControl(page);
      server.setVariant('v2');
      expect((await triggerSwUpdate(page)).state).toBe('installed');
      await expect(
        page.getByText('A new version of the app is ready.').and(onScreen(page)),
      ).toBeVisible();
      await animationsSettled(page);
      await scanState(page, 'toast-app-update');
    });
  });
});

test.describe('axe: desktop layout', () => {
  // The desktop layout moves the app nav and the sheet's tabs into a side
  // rail, so the main routes are scanned there too. `defaultBrowserType` is
  // dropped because a describe cannot switch browsers; it is Chromium anyway.
  const { defaultBrowserType: _, ...desktop } = devices['Desktop Chrome'];
  test.use(desktop);

  test('roster, library, settings and the Play tab', async ({ page }) => {
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);
    await gotoRoster(page);
    await animationsSettled(page);
    await scanState(page, 'desktop-roster');

    await gotoHeading(page, '/library', 'Library');
    await scanState(page, 'desktop-library');

    await gotoHeading(page, '/settings', 'Settings');
    await expect(settingsValue(page, 'Offline compendium')).toHaveText('Ready');
    await scanState(page, 'desktop-settings');

    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    await scanState(page, 'desktop-sheet-play');
  });
});
