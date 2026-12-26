import type { Locator, Page } from '@playwright/test';
import { casterFile } from '../fixtures/caster.ts';
import { jsonFile } from '../fixtures/characterFile.ts';
import { PINNED_TAG } from '../fixtures/mirror.ts';
import {
  animationsSettled,
  answerImportPreview,
  createBlankCharacter,
  editLink,
  gotoRoster,
  gotoRosterSettled,
  gotoSheetTab,
  importCharacterFile,
  onScreen,
  openImportSheet,
  openSheetMenu,
  sheetMenuButton,
  skipOfflineReadyNotice,
} from '../support/app.ts';
import { getCharacter, putSetting } from '../support/idb.ts';
import { expect, test } from '../support/test.ts';

/**
 * Touch target sizes, measured (A11Y-002, #113). The unit guard
 * (`src/features/sheet/tabs/targetSize.test.tsx`) only checks that the sheet's
 * small controls carry a sizing class; this measures the boxes the browser
 * lays out, on the project's phone:
 *
 * - the inventoried controls (HP, exhaustion and pool steppers, death saves,
 *   Stats checks, score breakdowns, saves and skills, Items menus and
 *   containers, Build's and the creator's steppers, the back links, a
 *   collection page's actions and a missing collection's "Back to the
 *   Workshop") are at least 44 by 44, and pips and item quantity steppers at
 *   least 32 wide by 44 tall (an owner decision, recorded in
 *   docs/a11y-audit.md);
 * - every other visible control is at least 24 by 24 (WCAG 2.5.8), except
 *   a roll chip in a sentence, which 2.5.8 exempts.
 *
 * The box measured is the element's own, as axe's `target-size` rule measures
 * it: a padded hit area drawn by a pseudo-element would not count.
 */

/** Inventoried controls. */
const LARGE = { width: 44, height: 44 };
/** Pips: full height, narrower so a 12-use row still fits two lines at 320px. */
const PIP = { width: 32, height: 44 };
/** WCAG 2.5.8's floor. */
const FLOOR = { width: 24, height: 24 };

/** Sub-pixel layout: a 44px box can measure 43.99. */
const EPSILON = 0.01;

interface Box {
  name: string;
  width: number;
  height: number;
}

function tooSmall(boxes: Box[], min: { width: number; height: number }): Box[] {
  return boxes.filter((b) => b.width < min.width - EPSILON || b.height < min.height - EPSILON);
}

/** Each element's accessible name (near enough) and its box. */
function boxesOf(locator: Locator): Promise<Box[]> {
  return locator.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ');
      return { name: name.trim(), width: r.width, height: r.height };
    }),
  );
}

/**
 * Every inventoried control `locator` matches is at least `min`, and there are
 * `count` of them, so a renamed control cannot drop out of the check unseen.
 */
async function expectTargets(
  locator: Locator,
  count: number,
  min: { width: number; height: number } = LARGE,
): Promise<void> {
  await expect(locator).toHaveCount(count);
  const boxes = await boxesOf(locator);
  expect(tooSmall(boxes, min), `under ${min.width} by ${min.height}`).toEqual([]);
}

/**
 * Every visible control on the page (buttons, links, `summary` and
 * `role="button"`) is at least 24 by 24. Skipped: what is not shown (no box,
 * `sr-only`'s 1px clip, hidden, or inside a closed <details>). The one
 * exemption is a roll chip marked `data-inline-target` (`RollChip`'s `inline`)
 * with words of a sentence beside it: WCAG 2.5.8 exempts a target in a
 * sentence. A marked chip with no sentence around it fails, so the mark
 * cannot hide a stray control.
 */
async function expectFloor(page: Page): Promise<void> {
  const { boxes, unexplained } = await page.evaluate(() => {
    const boxes: Array<{ name: string; width: number; height: number }> = [];
    const unexplained: string[] = [];
    const controls = 'button, a[href], summary, [role="button"]';
    for (const el of document.querySelectorAll<HTMLElement>(controls)) {
      const r = el.getBoundingClientRect();
      // `checkVisibility` also rules out the inside of a closed <details>,
      // which Chromium still lays out (hidden by `content-visibility`).
      if (r.width <= 1 || r.height <= 1 || !el.checkVisibility({ visibilityProperty: true })) {
        continue;
      }
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ');
      if (el.hasAttribute('data-inline-target')) {
        const parent = el.parentElement;
        const inSentence =
          parent !== null &&
          [...parent.childNodes].some(
            (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
          );
        if (!inSentence) unexplained.push(name.trim());
        continue;
      }
      boxes.push({ name: name.trim(), width: r.width, height: r.height });
    }
    return { boxes, unexplained };
  });
  // A page of controls, so an empty query cannot pass for a clean one.
  expect(boxes.length).toBeGreaterThan(5);
  expect(unexplained, 'inline targets with no sentence around them').toEqual([]);
  expect(tooSmall(boxes, FLOOR), 'controls under 24 by 24').toEqual([]);
}

/**
 * Each of `locator`'s elements whose box overlaps another shown control's, by
 * both names, so two targets never share a point a finger could press. The
 * page's fixed and sticky bars float over whatever scrolls under them, so a
 * control in one is left out, unless the target is in the same bar: a Play
 * card's heading row (sticky) is measured against its own Move buttons. The
 * page is first scrolled to its top, where no Play heading is stuck over its
 * card (checked), so the headings are measured against their cards' controls
 * where they are laid out.
 */
async function overlaps(locator: Locator): Promise<string[]> {
  const page = locator.page();
  // Again on each try, read two frames later: a smooth scroll still running
  // (reorder mode's, to its banner) carries on to its end after a jump.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        window.scrollTo({ top: 0, behavior: 'instant' });
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
        return window.scrollY;
      }),
    )
    .toBe(0);
  const displaced = await page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLElement>('[data-play-heading]')].filter((row) => {
        const section = row.parentElement;
        if (section === null) return false;
        const natural =
          section.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(row).marginTop);
        return Math.abs(row.getBoundingClientRect().top - natural) > 0.5;
      }).length,
  );
  expect(displaced, 'Play headings stuck at the top of the page').toBe(0);
  return locator.evaluateAll((targets) => {
    const name = (el: Element) =>
      (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
    // The fixed or sticky box a control floats in, if any.
    const bar = (el: Element) => {
      for (let up: Element | null = el; up !== null; up = up.parentElement) {
        if (['fixed', 'sticky'].includes(getComputedStyle(up).position)) return up;
      }
      return null;
    };
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        'button, a[href], summary, [role="button"], input, select, textarea',
      ),
    ].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && el.checkVisibility({ visibilityProperty: true });
    });
    const found: string[] = [];
    for (const t of targets) {
      const a = t.getBoundingClientRect();
      for (const c of controls) {
        if (c === t || t.contains(c) || c.contains(t)) continue;
        const floats = bar(c);
        if (floats !== null && !floats.contains(t)) continue;
        const b = c.getBoundingClientRect();
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 0.5 && y > 0.5) found.push(`${name(t)} / ${name(c)}`);
      }
    }
    return found;
  });
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });

test.describe('touch target sizes', () => {
  test.beforeEach(async ({ page }) => {
    await skipOfflineReadyNotice(page);
  });

  test("a caster's Play tab, its death saves, and Build", async ({ page }) => {
    await gotoRosterSettled(page);
    // The caster is a stored blank character with classes from homebrew
    // (see fixtures/caster.ts), imported under an id of its own.
    const blankId = await createBlankCharacter(page);
    const blank = await getCharacter(page, blankId);
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-caster';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill');
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);

    await gotoSheetTab(page, id, 'Play');
    await expect(button(page, 'Level 1 slot 1')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(page.getByRole('link', { name: 'Back to characters', exact: true }), 1);
    await expectTargets(editLink(page), 1);
    await expectTargets(sheetMenuButton(page), 1);
    // The effect strip: the caster carries a level of exhaustion, so a
    // chip (its name and its x) and the end of the strip.
    await expectTargets(page.getByRole('list', { name: 'Active effects' }).getByRole('button'), 2);
    await expectTargets(button(page, 'Add an effect'), 1);
    await expectTargets(button(page, /^(Damage|Heal) [15] hit points?$/), 4);
    await expectTargets(button(page, /^(Damage|Heal)$/), 2);
    await expectTargets(button(page, /^(Spend|Restore) [15] Sorcery Points$/), 4);
    // 15 caster levels: 4, 3, 3, 3, 2, 1, 1 and 1 slots.
    await expectTargets(button(page, /^Level \d slot \d$/), 18, PIP);
    await expectTargets(button(page, /^Channel Divinity use \d$/), 1, PIP);
    await expectFloor(page);

    // The saving throws on Play, off by default: turned on from the menu,
    // the six chips and their Hide.
    const menu = await openSheetMenu(page);
    await menu.getByRole('menuitemcheckbox', { name: 'Saving throws on Play' }).click();
    await expect(page.getByRole('heading', { name: 'Saving throws' })).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, /^(STR|DEX|CON|INT|WIS|CHA) [+−]\d/), 6);
    await expectTargets(button(page, 'Hide saving throws'), 1);
    await expectFloor(page);

    // The picker holds On you now (the level of exhaustion, with its x), the
    // three starters (Bless, Guidance, Bardic Inspiration), each of the 14
    // conditions' toggles, exhaustion's stepper, the tab's Browse all row and,
    // last, Describe an effect.
    await button(page, 'Add an effect').click();
    const picker = page.getByRole('dialog', { name: 'Effects' });
    await expect(picker).toBeVisible();
    await animationsSettled(page);
    await expectTargets(
      picker.getByRole('list', { name: 'On you now' }).getByRole('button', { name: /^Remove / }),
      1,
    );
    await expectTargets(picker.locator('button[aria-pressed]'), 17);
    await expectTargets(
      picker.getByRole('button', { name: /^(Decrease|Increase) exhaustion$/ }),
      2,
    );
    await expectTargets(picker.getByRole('button', { name: /^Browse all \d+$/ }), 1);
    await expectTargets(picker.getByRole('button', { name: 'Describe an effect' }), 1);
    await expectFloor(page);
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();

    // The HP sheet, opened from the number: its quick amounts and its keypad,
    // then enough damage to reach 0, where the death saves appear under the
    // HP card.
    await page
      .getByRole('button', { name: /hit points$/ })
      .filter({ hasText: '/' })
      .click();
    const hpSheet = page.getByRole('dialog', { name: 'Hit points' });
    await expect(hpSheet).toBeVisible();
    await animationsSettled(page);
    await expectTargets(
      hpSheet.getByRole('group', { name: 'Add to the amount' }).getByRole('button'),
      4,
    );
    const keypad = hpSheet.getByRole('group', { name: 'Keypad' });
    await expectTargets(keypad.getByRole('button'), 12);
    await expectFloor(page);
    for (let i = 0; i < 3; i++) await keypad.getByRole('button', { name: '9' }).click();
    await hpSheet.getByRole('button', { name: 'Take 999 damage' }).click();
    await expect(hpSheet).toBeHidden();
    await animationsSettled(page);
    await expectTargets(button(page, /^Death save (success|fail) [123]$/), 6);
    await expectFloor(page);

    // Stats' "Show on Play": the label around the box is the target.
    await gotoSheetTab(page, id, 'Stats');
    await expect(page.getByRole('checkbox', { name: 'Show on Play' })).toBeChecked();
    await expectTargets(page.locator('label').filter({ hasText: 'Show on Play' }), 1);

    await gotoSheetTab(page, id, 'Build');
    // Every section open, and every picker in them, so all of Build is measured.
    // Opening one can reveal more, so this goes on until none is left (or
    // gives up, and the check below fails).
    const closed = page.getByRole('main').locator('details:not([open]) > summary');
    for (let i = 0; i < 50 && (await closed.count()) > 0; i++) await closed.first().click();
    await expect(closed).toHaveCount(0);
    await animationsSettled(page);
    await expectTargets(button(page, /^Remove a (Sorcerer|Cleric) level$/), 2);
    await expectTargets(button(page, /^(Decrease|Increase) [A-Z]{3}$/), 12);
    await expectFloor(page);
  });

  test("a caster's spell rows, on Play and the Spells tab", async ({ page }) => {
    await gotoRosterSettled(page);
    const blankId = await createBlankCharacter(page);
    const blank = await getCharacter(page, blankId);
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-spell-rows';
    // A long name that wraps or truncates, and a name narrower than the floor.
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', {
      filled: true,
      known: [{ name: 'Aid', source: 'E2EC' }],
    });
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);

    // Cast is only on the settled row: the name also shows while spells load.
    await gotoSheetTab(page, id, 'Play');
    await expect(button(page, 'Cast Aid')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await gotoSheetTab(page, id, 'Spells');
    await expect(button(page, 'Cast Aid')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
  });

  // The HP button (Play tab round 2, PR 20), once the page is scrolled past
  // the HP card: a 44px target at the start of the condition strip on the
  // phone, and in the header from 640px.
  test('the HP button, scrolled past the HP card, in the strip and in the header', async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-hp-button';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);

    for (const viewport of [null, { width: 800, height: 600 }]) {
      if (viewport !== null) await page.setViewportSize(viewport);
      await gotoSheetTab(page, id, 'Play');
      await animationsSettled(page);
      await button(page, 'Long rest').scrollIntoViewIfNeeded();
      const hp = button(page, /^HP \d+ of \d+/);
      await expect(hp).toBeVisible();
      await animationsSettled(page);
      await expectTargets(hp, 1);
      await expectFloor(page);
    }
  });

  test("Play's spell card past six spells: its search, Filters, Clear and filter chips", async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const blankId = await createBlankCharacter(page);
    const blank = await getCharacter(page, blankId);
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-spell-filters';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    // Six more spells beside the filled caster's lance: every casting time,
    // four levels, and some that concentrate.
    const json = JSON.parse(file.buffer.toString('utf8'));
    const concentrates = [
      { type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true },
    ];
    const spells = [
      ['Ember Flick', 0, 'action', undefined],
      ['Thornguard', 1, 'reaction', undefined],
      ['Bright Oath', 1, 'bonus', concentrates],
      ['Hold the Line', 2, 'bonus', concentrates],
      ['Stoneward', 2, 'minute', undefined],
      ['Skyward Stride', 3, 'action', concentrates],
    ] as const;
    for (const [name, level, unit, duration] of spells) {
      json.homebrew[0].json.spell.push({
        name,
        source: 'E2EC',
        level,
        school: 'A',
        time: [{ number: 1, unit }],
        duration: duration ?? [{ type: 'instant' }],
        entries: [`${name} does what it says.`],
      });
      json.character.spellcasting['sorcerer|e2ec'].known.push({ name, source: 'E2EC' });
    }
    await gotoRoster(page);
    await importCharacterFile(page, jsonFile(file.name, json));
    await answerImportPreview(page, previewTitle);

    await gotoSheetTab(page, id, 'Play');
    await expect(page.getByRole('searchbox', { name: 'Search spells' })).toBeVisible();
    await animationsSettled(page);
    // Filters looks 36px tall in a 44px target, as the header's Edit does.
    const filters = page.getByRole('button', { name: /^Filters/ });
    await expectTargets(filters, 1);
    // The levels and traits wait in its panel.
    await filters.click();
    await expect(filters).toHaveAttribute('aria-expanded', 'true');
    // A chip is 32px to the eye in a 44px target, as wide as its words.
    const CHIP = { width: FLOOR.width, height: LARGE.height };
    const chips = (name: string) =>
      page.getByRole('group', { name, exact: true }).getByRole('button');
    await expectTargets(chips('Spells by casting time'), 4, CHIP);
    await expectTargets(chips('Spells by level'), 4, CHIP);
    await expectTargets(chips('Spells by concentration and ritual'), 1, CHIP);
    // Clear shows once something is on, and takes a thumb too.
    await page
      .getByRole('group', { name: 'Spells by level', exact: true })
      .getByRole('button', { name: 'Level 1', exact: true })
      .click();
    await expectTargets(page.getByRole('button', { name: 'Clear', exact: true }), 1);
    await expectFloor(page);
  });

  test("Play's folding cards: each heading a 44px target, open or folded, over no other control", async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const blankId = await createBlankCharacter(page);
    const blank = await getCharacter(page, blankId);
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-folds';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);

    await gotoSheetTab(page, id, 'Play');
    const folds = page.locator('h2 > button[aria-expanded]');
    await expect(folds.first()).toBeVisible();
    await animationsSettled(page);
    const count = await folds.count();
    expect(count, 'cards that fold').toBeGreaterThan(2);
    await expectTargets(folds, count);
    expect(await overlaps(folds), 'open: a fold button over another control').toEqual([]);

    for (let i = 0; i < count; i++) await folds.nth(i).click();
    await expect(page.locator('h2 > button[aria-expanded="true"]')).toHaveCount(0);
    await animationsSettled(page);
    await expectTargets(folds, count);
    expect(await overlaps(folds), 'folded: a fold button over another control').toEqual([]);
    await expectFloor(page);
  });

  // A card's heading sticks under the sheet header (#636), so it is a layer
  // above the page; scrolling up from below, it still passes under the tab
  // bar, which stays whole and takes the tap.
  test("Play's card headings pass under the tab bar", async ({ page }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-under-tabs';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);
    await gotoSheetTab(page, id, 'Play');
    await expect(page.locator('[data-play-heading]').first()).toBeVisible();
    await animationsSettled(page);

    const rows = await page.locator('[data-play-heading]').count();
    expect(rows, 'card headings').toBeGreaterThan(2);
    const over: string[] = [];
    let measured = 0;
    for (let i = 0; i < rows; i++) {
      // The row's top 4px into the tab bar, with the page scrolled to put it there.
      const hit = await page.evaluate(async (n) => {
        const nav = document.querySelector('nav[aria-label="Character sheet"]');
        const row = document.querySelectorAll<HTMLElement>('[data-play-heading]')[n];
        if (nav === null || row === undefined) throw new Error('No tab bar or heading');
        const top = nav.getBoundingClientRect().top + 4;
        window.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
        for (let f = 0; f < 2; f++) await new Promise((done) => requestAnimationFrame(done));
        const box = row.getBoundingClientRect();
        if (Math.abs(box.top - top) > 0.5) return null;
        const at = document.elementFromPoint(box.left + box.width / 2, top + 2);
        return { name: row.textContent?.trim() ?? '', covered: at !== null && nav.contains(at) };
      }, i);
      if (hit === null) continue;
      measured++;
      if (!hit.covered) over.push(hit.name);
    }
    expect(measured, 'headings that could be scrolled to the tab bar').toBeGreaterThan(1);
    expect(over, 'a heading drawn over the tab bar').toEqual([]);

    // Still over its own card: a chip's raised number (chipFace.css) scrolled
    // under the stuck heading is hidden by it, not drawn through it. Room
    // below the page, so the card can scroll up far enough for its row to stick.
    await page.addStyleTag({ content: 'main { padding-bottom: 200vh !important; }' });
    const under = await page.evaluate(async () => {
      const num = document.querySelector<HTMLElement>('section:has(> [data-play-heading]) .cx-num');
      const row = num
        ?.closest('section')
        ?.querySelector<HTMLElement>(':scope > [data-play-heading]');
      if (num == null || row == null) throw new Error('No chip in a Play card');
      // The chip's middle moved to the stuck row's middle.
      // Where the row sticks: its own `top`, the sheet header's height.
      const header = Number.parseFloat(getComputedStyle(row).top);
      const target = header + row.getBoundingClientRect().height / 2;
      const box = num.getBoundingClientRect();
      window.scrollBy({ top: box.top + box.height / 2 - target, behavior: 'instant' });
      for (let f = 0; f < 2; f++) await new Promise((done) => requestAnimationFrame(done));
      const stuck = Math.abs(row.getBoundingClientRect().top - header) < 1;
      const now = num.getBoundingClientRect();
      const at = document.elementFromPoint(now.left + now.width / 2, now.top + now.height / 2);
      return { stuck, hidden: at !== null && row.contains(at) };
    });
    expect(under, 'a chip under the stuck heading').toEqual({ stuck: true, hidden: true });
  });

  // Plan PR 17: reorder mode's Move up and Move down on every card, and the
  // banner's Reset order and Done, are 44px targets over no other control,
  // before and after a move, on a phone and at 320px with text at 200%.
  test("Play's reorder mode: each move a 44px target, over no other control", async ({ page }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-reorder';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);

    for (const [viewport, css] of [
      [null, ''],
      [{ width: 320, height: 740 }, 'html { font-size: 200% !important; }'],
    ] as const) {
      if (viewport !== null) await page.setViewportSize(viewport);
      await gotoSheetTab(page, id, 'Play');
      if (css !== '') await page.addStyleTag({ content: css });
      const menu = await openSheetMenu(page);
      await menu.getByRole('menuitemcheckbox', { name: 'Reorder cards' }).click();
      await expect(page.getByRole('heading', { name: 'Reorder cards', exact: true })).toBeFocused();
      const folds = page.locator('h2 > button[aria-expanded]');
      const cards = await folds.count();
      expect(cards, 'cards to move').toBeGreaterThan(2);
      const moves = page.getByRole('button', { name: /^Move .* (up|down)$/ });
      await animationsSettled(page);
      await expectTargets(moves, cards * 2);
      await expectTargets(button(page, 'Reset order'), 1);
      await expectTargets(button(page, 'Done'), 1);
      const all = page.locator('h2 > button[aria-expanded], [data-play-move] > button');
      expect(await overlaps(all), 'a fold or move button over another control').toEqual([]);

      // The last card moved up: the rows change, the targets do not.
      await moves.nth(cards * 2 - 2).click();
      await animationsSettled(page);
      await expectTargets(moves, cards * 2);
      expect(await overlaps(all), 'after a move').toEqual([]);
      await expectFloor(page);
      await button(page, 'Reset order').click();
      await button(page, 'Done').click();
      await expect(moves).toHaveCount(0);
    }
  });

  test('a collection of yours, on its page', async ({ page }) => {
    await gotoRosterSettled(page);
    // A collection of your own, so its page has every action: an entry to
    // open, rename or delete, and one to add.
    await page.goto('/workshop/new/feat');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Target Gift');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL(/\/workshop\/edit\/feat\//);

    await page.goto('/workshop?shelf=collections');
    await page.getByRole('link', { name: /^My homebrew\s*,/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'My homebrew' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Target Gift\s*,/ })).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, 'Back'), 1);
    await expectTargets(page.getByRole('switch', { name: 'Use My homebrew', exact: true }), 1);
    await expectTargets(page.getByRole('link', { name: /^Target Gift\s*,/ }), 1);
    await expectTargets(button(page, 'More for Target Gift'), 1);
    await expectTargets(page.getByRole('link', { name: 'Add to My homebrew', exact: true }), 1);
    await expectTargets(button(page, 'Export a file'), 1);
    await expectTargets(button(page, 'Delete this collection'), 1);
    await expectFloor(page);
  });

  test("the Workshop home's Library link, a collection's link and a missing collection", async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    // Nothing of the player's yet: the empty Yours shelf, with the Library in its sentence.
    await page.goto('/workshop');
    const empty = page.getByRole('region', { name: 'Make it yours' });
    await expect(empty).toBeVisible();
    await animationsSettled(page);
    await expectTargets(empty.getByRole('link', { name: 'Library', exact: true }), 1, FLOOR);
    await expectFloor(page);

    // A collection that came by a link, so its page links the file. A link
    // short enough for one line: a wrapped one is two lines tall anyway.
    const url = 'https://cdn.jsdelivr.net/tt.json';
    await page.route(url, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          _meta: { sources: [{ json: 'TTD', full: 'Target Tides' }] },
          spell: [{ name: 'Target Riptide', source: 'TTD', level: 1, entries: ['Pull.'] }],
        }),
      }),
    );
    const sheet = await openImportSheet(page);
    await sheet.getByRole('button', { name: 'A link', exact: true }).click();
    await sheet.getByRole('textbox', { name: 'Link to a JSON homebrew file' }).fill(url);
    await sheet.getByRole('button', { name: 'Read it', exact: true }).click();
    await answerImportPreview(page, 'Import "tt.json"?');
    await page.getByRole('link', { name: /^Target Tides\s*,/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Target Tides' })).toBeVisible();
    await animationsSettled(page);
    await expectTargets(page.getByRole('link', { name: url, exact: true }), 1, FLOOR);
    await expectFloor(page);

    await page.goto('/workshop/collection/no-such-file');
    await expect(
      page.getByText('This collection is no longer on this device.').and(onScreen(page)),
    ).toBeVisible();
    await animationsSettled(page);
    await expectTargets(page.getByRole('link', { name: 'Back to the Workshop', exact: true }), 1);
  });

  test('the Workshop editors: a feat with a card, and a spell with a damage card', async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    // A checkbox is drawn 18px square inside its label, and the label, the
    // height of a tap, is what takes the press: that is the box measured.
    const checkLabel = (name: string) =>
      page.locator('label').filter({ has: page.getByRole('checkbox', { name, exact: true }) });

    await page.goto('/workshop/new/feat');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Target Gift');
    await button(page, 'Speed').click();
    const remove = button(page, /^Remove .* to your Speed$/);
    await expect(remove).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, 'Back'), 1);
    await expectTargets(remove, 1);
    await expectTargets(checkLabel('Can be taken more than once'), 1);
    // The card's own toggles, under its boxes.
    await expectTargets(button(page, /^(Only while|Grows with level|Rules version)$/), 3, FLOOR);
    await expectTargets(button(page, 'Save'), 1, FLOOR);
    await expectFloor(page);

    // A spell's About it has selects and chip picks of its own, its tags are
    // in a fold, and a damage card has its dice and type beside the preview.
    await page.goto('/workshop/new/spell');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Target Bolt');
    await button(page, 'Material').click();
    await button(page, 'Damage').click();
    await expect(button(page, /^Remove .* damage$/)).toBeVisible();
    await page.getByRole('main').locator('details > summary').click();
    await expect(page.getByRole('main').locator('details')).toHaveAttribute('open', '');
    await animationsSettled(page);
    await expectTargets(button(page, 'Back'), 1);
    await expectTargets(page.getByRole('combobox', { name: 'Level', exact: true }), 1, FLOOR);
    await expectTargets(
      page.getByRole('group', { name: 'Components', exact: true }).getByRole('button'),
      4,
      FLOOR,
    );
    await expectTargets(checkLabel('Consumed by the spell'), 1);
    await expectTargets(checkLabel('Can be cast as a ritual'), 1);
    await expectTargets(button(page, /^Remove .* damage$/), 1);
    await expectFloor(page);
  });

  test("the creator's abilities step, on point buy", async ({ page }) => {
    await gotoRosterSettled(page);
    await page.goto('/create?step=abilities');
    await expect(page.getByRole('heading', { level: 1, name: 'Abilities' })).toBeVisible();
    await button(page, 'Point buy').click();
    await expect(button(page, 'Point buy')).toHaveAttribute('aria-pressed', 'true');
    await animationsSettled(page);
    await expectTargets(
      page.getByRole('link', { name: 'Back to characters (your draft is kept)' }),
      1,
    );
    await expectTargets(button(page, /^(Decrease|Increase) [A-Z]{3}$/), 12);
    await expectFloor(page);
  });

  test('a spell row while its file loads, on Play and the Spells tab', async ({ page, mirror }) => {
    mirror.setHold((_tag, path) => path === 'spells/spells-phb.json');
    await gotoRoster(page);
    await expect
      .poll(() => mirror.hits.get(`${PINNED_TAG}:spells/spells-phb.json`) ?? 0)
      .toBeGreaterThan(0);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-pending-spells';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', {
      known: [
        { name: 'Fireball', source: 'PHB' },
        { name: 'Aid', source: 'PHB' },
      ],
    });
    const json = JSON.parse(file.buffer.toString('utf8'));
    json.character.addedSpells = [
      { spell: { name: 'Hex', source: 'PHB' }, ability: 'cha', uses: 'long' },
    ];
    await gotoRoster(page);
    await importCharacterFile(page, jsonFile(file.name, json));
    await answerImportPreview(page, previewTitle);

    await gotoSheetTab(page, id, 'Play');
    await expect(button(page, 'Fireball')).toBeVisible();
    await expect(button(page, 'Aid')).toBeVisible();
    await expect(button(page, 'Hex')).toBeVisible();
    // Pending rows offer no Cast while the spell file has not arrived.
    await expect(button(page, /^Cast (Fireball|Aid|Hex)/)).toHaveCount(0);
    await animationsSettled(page);
    await expectTargets(button(page, /^(Fireball|Aid|Hex)$/), 3, FLOOR);
    await expectFloor(page);

    await gotoSheetTab(page, id, 'Spells');
    await expect(page.getByRole('heading', { name: 'Waiting for spell details' })).toBeVisible();
    await expect(button(page, 'Fireball')).toBeVisible();
    await expect(button(page, 'Aid')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, /^(Fireball|Aid)$/), 2, FLOOR);
    await expectFloor(page);

    mirror.releaseHeld();
  });

  test("a granted spell's row on Play", async ({ page }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-granted-spells';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    const json = JSON.parse(file.buffer.toString('utf8'));
    json.homebrew[0].json.spell.push(
      {
        name: 'Searing Bolt',
        source: 'E2EC',
        level: 1,
        school: 'V',
        time: [{ number: 1, unit: 'action' }],
        duration: [{ type: 'instant' }],
        spellAttack: ['R'],
        entries: ['Deals {@damage 2d6} fire damage.'],
      },
      {
        name: 'Hex',
        source: 'E2EC',
        level: 1,
        school: 'E',
        time: [{ number: 1, unit: 'bonus' }],
        duration: [{ type: 'timed', duration: { type: 'hour', amount: 1 }, concentration: true }],
        entries: ['Curse a target for {@damage 1d6} necrotic damage.'],
      },
    );
    json.homebrew[0].json.item = [
      {
        name: 'Wand of Searing',
        source: 'E2EC',
        type: 'WD',
        rarity: 'rare',
        additionalSpells: [
          {
            ability: 'cha',
            innate: { _: { daily: { '1e': ['searing bolt|e2ec'], '3e': ['hex|e2ec'] } } },
          },
        ],
        entries: ['Casts Searing Bolt and Hex.'],
      },
    ];
    json.character.equipment.push({
      id: 'wand-searing',
      ref: { name: 'Wand of Searing', source: 'E2EC' },
      qty: 1,
      equipped: true,
      attuned: false,
    });
    json.character.addedSpells = [
      { spell: { name: 'Fireball', source: 'PHB' }, ability: 'cha', uses: 'long' },
    ];
    await gotoRoster(page);
    await importCharacterFile(page, jsonFile(file.name, json));
    await answerImportPreview(page, previewTitle);

    await gotoSheetTab(page, id, 'Play');
    await expect(page.getByRole('heading', { name: 'Innate & granted spells' })).toBeVisible();
    await expect(button(page, 'Searing Bolt use 1')).toBeVisible();
    await expect(button(page, 'Hex use 3')).toBeVisible();
    await expect(button(page, 'Fireball use 1')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, 'Innate & granted spells'), 1);
    await expectTargets(button(page, /^(Searing Bolt|Hex|Fireball) use \d$/), 5, PIP);
    await expectFloor(page);
  });

  test("the Spells tab's Choose view", async ({ page }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-spells-choose';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', {
      filled: true,
      known: [{ name: 'Fireball', source: 'PHB' }],
    });
    const json = JSON.parse(file.buffer.toString('utf8'));
    json.homebrew[0].json.spell.push(
      {
        name: 'Aid',
        source: 'E2EC',
        level: 2,
        school: 'A',
        time: [{ number: 1, unit: 'action' }],
        duration: [{ type: 'timed', duration: { type: 'hour', amount: 8 } }],
        classes: {
          fromClassList: [
            { name: 'Sorcerer', source: 'E2EC' },
            { name: 'Cleric', source: 'E2EC' },
          ],
        },
        entries: ['Bolsters up to three allies.'],
      },
      {
        name: 'Ember Flick',
        source: 'E2EC',
        level: 0,
        school: 'V',
        time: [{ number: 1, unit: 'action' }],
        duration: [{ type: 'instant' }],
        classes: { fromClassList: [{ name: 'Sorcerer', source: 'E2EC' }] },
        entries: ['A spark flies out.'],
      },
    );
    await gotoRoster(page);
    await importCharacterFile(page, jsonFile(file.name, json));
    await answerImportPreview(page, previewTitle);

    await gotoSheetTab(page, id, 'Spells');
    await button(page, 'Choose spells').click();
    await expect(page.getByRole('switch', { name: 'Learn Fireball' })).toBeVisible();
    // Reveal Cleric's locked level 2 spell too, so Prepare switches and the offer button are measured.
    await button(page, /Show them anyway$/).click();
    const closed = page.getByRole('main').locator('details:not([open]) > summary');
    for (let i = 0; i < 20 && (await closed.count()) > 0; i++) await closed.first().click();
    await expect(closed).toHaveCount(0);
    await animationsSettled(page);
    await expectTargets(page.getByRole('switch', { name: /^(Learn|Prepare) / }), 5);
    await expectFloor(page);
  });

  test('the Stats, Items and Features tabs', async ({ page }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-other-tabs';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    const json = JSON.parse(file.buffer.toString('utf8'));
    json.character.play.conditions.push({ id: 'Poisoned' });
    json.homebrew[0].json.baseitem.push({
      name: 'Oil',
      source: 'E2EC',
      type: 'G',
      weight: 1,
    });
    json.character.equipment.push(
      {
        id: 'club-stack',
        ref: { name: 'Club', source: 'PHB' },
        qty: 2,
        equipped: false,
        attuned: false,
      },
      {
        id: 'oil-flask',
        ref: { name: 'Oil', source: 'E2EC' },
        qty: 1,
        equipped: false,
        attuned: false,
      },
    );
    json.character.addedSpells = [
      { spell: { name: 'Fireball', source: 'PHB' }, ability: 'cha', uses: 'long' },
    ];
    await gotoRoster(page);
    await importCharacterFile(page, jsonFile(file.name, json));
    await answerImportPreview(page, previewTitle);

    // Stats: checks, score breakdowns, saves, skills, Show on Play and Ignore once.
    await gotoSheetTab(page, id, 'Stats');
    await expect(button(page, /^Roll STR check/)).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, /^Roll (STR|DEX|CON|INT|WIS|CHA) check/), 6);
    await expectTargets(button(page, /^(STR|DEX|CON|INT|WIS|CHA) score \d+.*: breakdown$/), 6);
    await expectTargets(button(page, /^(STR|DEX|CON|INT|WIS|CHA) [+−]\d/), 6);
    await expectTargets(page.locator('label').filter({ hasText: 'Show on Play' }), 1);
    await expectTargets(
      button(page, /^Ignore once: your next ability check without these effects$/),
      2,
    );
    await expectTargets(
      page
        .getByRole('heading', { name: 'Skills', exact: true })
        .locator('..')
        .getByRole('button')
        .filter({ hasNotText: 'Ignore once' }),
      18,
    );
    await expectFloor(page);

    // Items: equipped and counted rows, containers, Add container and Add item sheets.
    await gotoSheetTab(page, id, 'Items');
    await expect(button(page, 'Decrease Club quantity')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, /^(Decrease|Increase) Club quantity$/), 2, PIP);
    await expectTargets(button(page, /^Options for (Sunforged Longsword|Club|Oil)$/), 3);
    await expectTargets(button(page, 'Oil'), 1, FLOOR);
    await expectTargets(button(page, 'Add item'), 1);
    await expectTargets(button(page, 'Add container'), 1);
    await expectFloor(page);

    await button(page, 'Add container').click();
    const containerSheet = page.getByRole('dialog', { name: 'Add container' });
    await expect(containerSheet).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await containerSheet.getByRole('button', { name: 'Bag of Holding', exact: true }).click();
    await expect(containerSheet).toBeHidden();
    await expect(button(page, 'Manage Bag of Holding')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, 'Manage Bag of Holding'), 1);
    await expectFloor(page);

    await button(page, 'Add item').click();
    const addItem = page.getByRole('dialog', { name: 'Add item' });
    await expect(addItem).toBeVisible();
    await addItem.getByRole('button', { name: /^Weapons/ }).click();
    await expect(addItem.getByRole('button', { name: /^Sunforged Longsword\b/ })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await page.keyboard.press('Escape');
    await expect(addItem).toBeHidden();

    // Features: granted spells, feature folds, bio, campaign log entry and delete.
    await gotoSheetTab(page, id, 'Features');
    const closed = page.getByRole('main').locator('details:not([open]) > summary');
    for (let i = 0; i < 20 && (await closed.count()) > 0; i++) await closed.first().click();
    await expect(closed).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Met Strahd');
    await button(page, 'Add entry').click();
    await expect(button(page, 'Delete Met Strahd')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, /^Fireball\b/), 1);
    await expectTargets(button(page, 'Delete Met Strahd'), 1);
    await expectFloor(page);
  });

  test('the library: home, search, lists, detail pages and missing routes', async ({ page }) => {
    await gotoRosterSettled(page);
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'e2e-lib-caster';
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
    await gotoRoster(page);
    await importCharacterFile(page, file);
    await answerImportPreview(page, previewTitle);

    await page.goto('/library');
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await page.getByLabel('Search everything').fill('fire');
    await expect(page.getByRole('link', { name: /Fireball/ })).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, 'Clear search'), 1);
    await expectFloor(page);

    await page.goto('/library/spell');
    await expect(page.getByRole('link', { name: /Fireball/ })).toBeVisible();
    await page.getByLabel('Level').selectOption('3');
    await expect(button(page, 'Clear filters')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(page.getByRole('link', { name: 'Back to the library', exact: true }), 1);
    await expectFloor(page);

    await page.goto('/library/item');
    await expect(page.getByRole('heading', { level: 1, name: 'Items' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Basic equipment', exact: true })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await page.goto('/library/baseitem');
    await expect(page.getByRole('heading', { level: 1, name: 'Basic equipment' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Items', exact: true })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await page.goto('/library/spell/Fireball%7CPHB');
    await expect(page.getByRole('heading', { level: 1, name: 'Fireball' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sorcerer', exact: true })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await page.goto('/library/class/Sorcerer%7CE2EC');
    await expect(page.getByRole('heading', { level: 1, name: 'Sorcerer' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Font of Magic', exact: true })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await page.goto('/library/spell/no-such-spell');
    await expect(button(page, 'Download this section again')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse spells', exact: true })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await page.goto('/library/no-such-section');
    const backToLibrary = page.getByRole('link', { name: 'Back to the library', exact: true });
    await expect(backToLibrary).toBeVisible();
    await animationsSettled(page);
    await expectTargets(backToLibrary, 1);

    // Search with a book hidden shows the "more in sources you've hidden" button.
    await putSetting(page, 'sourcePolicy', { mode: 'all', except: ['PHB'] });
    await page.goto('/library');
    await page.getByLabel('Search everything').fill('fire');
    await expect(button(page, /more in sources you.ve hidden/)).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
  });

  test('Settings and the theme editor', async ({ page }) => {
    await gotoRosterSettled(page);
    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await page.locator('summary', { hasText: 'Storage details' }).click();
    await button(page, 'Check for data updates').click();
    await expect(page.getByLabel('Switch version')).toBeVisible();
    await page
      .getByRole('group', { name: 'Auto-dismiss delay' })
      .getByRole('button', { name: 'Custom', exact: true })
      .click();
    await expect(page.getByRole('textbox', { name: 'Seconds' })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    await page.goto('/settings/theme');
    await expect(page.getByRole('heading', { level: 1, name: 'Make a theme' })).toBeVisible();
    const closed = page.getByRole('main').locator('details:not([open]) > summary');
    for (let i = 0; i < 20 && (await closed.count()) > 0; i++) await closed.first().click();
    await expect(closed).toHaveCount(0);
    const hex = page.locator('[data-token-row="brand"]').getByRole('textbox', { name: /hex code/ });
    await hex.fill('#5ee0c8');
    await hex.press('Enter');
    await expect(page.locator('[data-token-row="brand-hover"]')).toContainText('Follows Action');
    await animationsSettled(page);
    await expectTargets(button(page, 'Back'), 1);
    await expectTargets(button(page, 'Undo'), 1);
    await expectTargets(button(page, 'Save'), 1);
    await expectFloor(page);
  });

  test("the creator's steps other than abilities", async ({ page }) => {
    await gotoRosterSettled(page);
    // A homebrew caster with starting equipment and skill choices so every
    // step draws real controls.
    const blank = await getCharacter(page, await createBlankCharacter(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const { file, previewTitle } = casterFile(blank, 'e2e-creator-brew', 'Seed', { filled: true });
    const json = JSON.parse(file.buffer.toString('utf8'));
    const sorc = json.homebrew[0].json.class.find((c: { name: string }) => c.name === 'Sorcerer');
    sorc.startingEquipment = {
      defaultData: [
        {
          a: ['club|phb'],
          b: [{ value: 1000 }],
        },
      ],
      goldAlternative: '{@dice 3d4 × 10}',
    };
    await gotoRoster(page);
    await importCharacterFile(page, jsonFile(file.name, json));
    await answerImportPreview(page, previewTitle);

    // Basics: name, rules version, Change sources sheet, and continuing draft bar.
    await page.goto('/create');
    await expect(page.getByRole('heading', { level: 1, name: 'Basics' })).toBeVisible();
    await expect(button(page, 'Change sources')).toBeVisible();
    await page.getByRole('textbox', { name: 'Character name', exact: true }).fill('Thorin');
    await animationsSettled(page);
    await expectTargets(
      page.getByRole('link', { name: 'Back to characters (your draft is kept)' }),
      1,
    );
    await expectFloor(page);

    await button(page, 'Change sources').click();
    const sourcesSheet = page.getByRole('dialog', { name: 'Character sources' });
    await expect(sourcesSheet).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await page.keyboard.press('Escape');
    await expect(sourcesSheet).toBeHidden();

    // Class: picker list, then picked class with level steppers and OriginChoices.
    await button(page, 'Next: Class').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Class' })).toBeVisible();
    await expect(button(page, 'Sorcerer')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await button(page, 'Sorcerer').click();
    await expect(button(page, 'Change class')).toBeVisible();
    await animationsSettled(page);
    await expectTargets(button(page, /^(Decrease|Increase) level$/), 2);
    await expectFloor(page);

    // Species: picker list, then picked species.
    await button(page, 'Next: Species / Race').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Species / Race' })).toBeVisible();
    await expect(button(page, 'Elf')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await button(page, 'Elf').click();
    await expect(button(page, 'Change species')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    // Skip abilities (covered by its own test) -> Background.
    await page.goto('/create?step=background');
    await expect(page.getByRole('heading', { level: 1, name: 'Background' })).toBeVisible();
    await expect(button(page, 'Acolyte')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await button(page, 'Acolyte').click();
    await expect(button(page, 'Change background')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    // Equipment: bundle choices and gold alternative.
    await button(page, 'Next: Equipment').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Equipment' })).toBeVisible();
    await expect(button(page, /^Take starting gold instead of gear/)).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await button(page, /^Take starting gold instead of gear/).click();
    await expect(button(page, /^Roll /)).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
    await button(page, 'Starting equipment bundles').click();

    // Spells step: wait for the spell list, reveal locked spells, and open folds.
    await button(page, 'Next: Spells').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Spells' })).toBeVisible();
    await expect(button(page, /Show them anyway$/)).toBeVisible();
    await button(page, /Show them anyway$/).click();
    const closed = page.getByRole('main').locator('details:not([open]) > summary');
    for (let i = 0; i < 20 && (await closed.count()) > 0; i++) await closed.first().click();
    await expect(closed).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Learn Fireball' })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    // Choices step.
    await button(page, 'Next: Choices').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Choices' })).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    // Review step.
    await button(page, 'Next: Review').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
    await expect(button(page, /^Create character/)).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);

    // Entering /create afresh with a non-blank draft shows "Start over".
    await page.goto('/create');
    await expect(button(page, 'Start over')).toBeVisible();
    await animationsSettled(page);
    await expectFloor(page);
  });
});
