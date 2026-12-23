import { devices, type Locator, type Page } from '@playwright/test';
import { casterFile, type SpellRef } from '../fixtures/caster.ts';
import { jsonFile } from '../fixtures/characterFile.ts';
import { manySpells, spellName } from '../fixtures/manySpells.ts';
import {
  animationsSettled,
  answerImportPreview,
  characterLink,
  createBlankCharacter,
  editLink,
  exportCharacter,
  gotoRoster,
  gotoRosterSettled,
  gotoSheetTab,
  importButton,
  importCharacterFile,
  importPreview,
  newCharacterButton,
  newCharacterSheet,
  renameCharacter,
  SHEET_TABS,
  type SheetTab,
  sheetMenuButton,
  skipOfflineReadyNotice,
} from '../support/app.ts';
import { getCharacter } from '../support/idb.ts';
import { expect, test } from '../support/test.ts';

/**
 * Keyboard operation (A11Y-003), the automated half of the manual keyboard
 * and focus checks in docs/a11y-audit.md. Every dialog and drawer is opened
 * from its trigger with Enter, and must take focus, keep Tab and Shift+Tab
 * inside (each pressed two more times than it has controls, visiting every
 * one), close on Escape and hand focus back to the trigger. The roster, the
 * library and the sheet's tabs are driven by Tab and Enter alone, and the
 * library's virtualized list is tabbed through end to end.
 *
 * At a desktop size, where a keyboard is most likely: no touch, and the app
 * nav and the sheet's tabs in a side rail. `defaultBrowserType` is dropped
 * because a describe cannot switch browsers; it is Chromium anyway.
 */
const { defaultBrowserType: _, ...desktop } = devices['Desktop Chrome'];
test.use(desktop);

const NAME = 'Brin Ashdown';

/** What is focused, for failure messages. */
function describeFocus(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (el === null || el === document.body) return 'nothing';
    const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? '';
    return `${el.tagName.toLowerCase()} "${name}"`;
  });
}

function isFocused(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => el === document.activeElement);
}

/**
 * Presses Tab from where focus is until `target` has it, as a keyboard user
 * looking for a control would, and fails if it is not reached in `max` presses
 * or Tab runs off the end of the page first. So consecutive calls also check
 * that their targets come in that order.
 */
async function tabTo(page: Page, target: Locator, max = 120): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await isFocused(target)) return;
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement === document.body)) {
      throw new Error(`Tab ran off the end of the page before reaching ${target}`);
    }
  }
  expect(await isFocused(target), `Tab reached ${target} in ${max} presses`).toBe(true);
}

/**
 * Moves focus to the top of the page, as a fresh load leaves it. A plain
 * blur is not enough: the browser would carry on tabbing from where the
 * blurred element was.
 */
async function focusPageStart(page: Page): Promise<void> {
  await page.evaluate(() => {
    const body = document.body;
    body.tabIndex = -1;
    body.focus();
    body.removeAttribute('tabindex');
  });
}

/**
 * The focused control shows it: it matches `:focus-visible` and draws an
 * outline at least 2px wide, and some of its box can be seen, not every point
 * sampled across it covered by something else (a sticky bar, say).
 */
async function expectFocusShown(page: Page): Promise<void> {
  const seen = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || el === document.body) return { what: 'nothing', ring: false, seen: false };
    const style = getComputedStyle(el);
    const ring =
      el.matches(':focus-visible') &&
      style.outlineStyle !== 'none' &&
      Number.parseFloat(style.outlineWidth) >= 2;
    const b = el.getBoundingClientRect();
    let seen = false;
    for (const fx of [0.1, 0.5, 0.9]) {
      for (const fy of [0.1, 0.5, 0.9]) {
        const hit = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (hit !== null && el.contains(hit)) seen = true;
      }
    }
    const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? '';
    return { what: `${el.tagName.toLowerCase()} "${name}"`, ring, seen };
  });
  expect(seen.ring, `${seen.what} draws a focus ring`).toBe(true);
  expect(seen.seen, `${seen.what} is in sight, not covered`).toBe(true);
}

/**
 * Where focus is relative to `dialog`: the index of the focused element among
 * the dialog's drawn tabbable elements, -1 for anything else inside it, or
 * null when focus is outside it. Also whether the dialog element itself has
 * focus, and how many tabbable elements there are.
 */
function focusIn(dialog: Locator): Promise<{ at: number | null; self: boolean; count: number }> {
  return dialog.evaluate((root) => {
    // A control in a closed fold, other than the fold's summary: Tab skips
    // it, though Chrome still gives it boxes (the Short rest's "Healing from
    // an ally").
    const folded = (el: HTMLElement) => {
      const fold = el.closest('details:not([open])');
      return fold !== null && fold.querySelector(':scope > summary')?.contains(el) !== true;
    };
    // A radio group is one Tab stop: its checked radio, else its first (a
    // rule's sheet).
    const offStop = (el: HTMLElement) => {
      if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || el.name === '') return false;
      const group = [
        ...root.querySelectorAll<HTMLInputElement>(
          `input[type="radio"][name="${CSS.escape(el.name)}"]`,
        ),
      ];
      return el !== (group.find((r) => r.checked) ?? group[0]);
    };
    const list = [
      ...root.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]'),
    ].filter(
      (el) =>
        el.tabIndex >= 0 &&
        !(el as HTMLButtonElement).disabled &&
        el.getClientRects().length > 0 &&
        !folded(el) &&
        !offStop(el),
    );
    const active = document.activeElement;
    const at =
      active === null || !root.contains(active) ? null : list.indexOf(active as HTMLElement);
    return { at, self: active === root, count: list.length };
  });
}

/**
 * Focus is inside `dialog`, and Tab and Shift+Tab, each pressed two more
 * times than it has tabbable elements, keep it there and visit every one.
 * A dialog with nothing to tab to must hold focus on itself throughout.
 */
async function expectTrapped(page: Page, dialog: Locator): Promise<void> {
  await expect
    .poll(async () => (await focusIn(dialog)).at, { message: 'focus moved into the dialog' })
    .not.toBeNull();
  const { count } = await focusIn(dialog);
  for (const key of ['Tab', 'Shift+Tab']) {
    const seen = new Set<number>();
    for (let i = 0; i < count + 2; i++) {
      await page.keyboard.press(key);
      const { at, self } = await focusIn(dialog);
      if (at === null) {
        throw new Error(`${key} x${i + 1} left the dialog for ${await describeFocus(page)}`);
      }
      if (count === 0 && !self) {
        throw new Error(
          `${key} x${i + 1} moved off the empty dialog to ${await describeFocus(page)}`,
        );
      }
      if (at >= 0) seen.add(at);
    }
    expect(seen.size, `${key} visits every control in the dialog`).toBe(count);
  }
}

/** Escape closes `dialog`, and focus lands back on `opener`. */
async function escapeReturnsTo(page: Page, dialog: Locator, opener: Locator): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect.poll(() => isFocused(opener), { message: `focus back on ${opener}` }).toBe(true);
}

/**
 * Opens `dialog` by pressing Enter on `opener`, runs `onOpen` (a check of
 * where focus landed), checks the trap, closes it with Escape and checks
 * focus came back. `opener` is focused directly: how Tab reaches it is the
 * page tests' business.
 */
async function checkDialog(
  page: Page,
  opener: Locator,
  dialog: Locator,
  onOpen?: () => Promise<void>,
): Promise<void> {
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await animationsSettled(page);
  await onOpen?.();
  await expectTrapped(page, dialog);
  await escapeReturnsTo(page, dialog, opener);
}

/**
 * Stores the caster (fixtures/caster.ts), built on a blank character, and
 * returns its id: a character whose tab bar has all five tabs. `known` lists
 * spells on its Play tab; `backpack` fills its sheet out with that many
 * swords in the backpack.
 */
async function importCaster(
  page: Page,
  known: readonly SpellRef[] = [],
  backpack = 0,
): Promise<string> {
  const blank = await getCharacter(page, await createBlankCharacter(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'keyboard-caster';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', {
    known,
    ...(backpack > 0 && { filled: true, backpack }),
  });
  await gotoRoster(page);
  await importCharacterFile(page, file);
  await answerImportPreview(page, previewTitle);
  return id;
}

/** One homebrew collection holding one spell, as a file to import. */
const HOMEBREW = jsonFile('key-brew.json', {
  _meta: {
    sources: [{ json: 'KEY', abbreviation: 'KEY', full: 'Keyboard Brew', version: '1.0.0' }],
  },
  spell: [{ name: 'Key Bolt', source: 'KEY', level: 1, school: 'V' }],
});

test.describe('keyboard: dialogs and drawers', () => {
  test.beforeEach(async ({ page }) => {
    await skipOfflineReadyNotice(page);
  });

  test('the roster: actions, rename, delete and the import preview', async ({ page }) => {
    await gotoRosterSettled(page);
    await createBlankCharacter(page);
    await gotoRoster(page);
    await renameCharacter(page, 'New hero', NAME);

    // New character's choice of the wizard or a blank sheet.
    await checkDialog(page, newCharacterButton(page), newCharacterSheet(page));

    const opener = page.getByRole('button', { name: `Actions for ${NAME}` });
    const actions = page.getByRole('dialog', { name: NAME });
    await checkDialog(page, opener, actions);

    // Rename and Delete open from the actions sheet as it closes, and focus
    // goes back to the row's Actions button, where the chain started.
    for (const [choice, title] of [
      ['Rename', 'Rename hero'],
      ['Delete', `Delete ${NAME}?`],
    ] as const) {
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(actions).toBeVisible();
      await tabTo(page, actions.getByRole('button', { name: choice }), 10);
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      await animationsSettled(page);
      await expectTrapped(page, dialog);
      await escapeReturnsTo(page, dialog, opener);
    }

    // A character file's preview (IMP-002), opened from the import button.
    const { json } = await exportCharacter(page, NAME);
    await expect(actions).toBeHidden();
    const importer = importButton(page);
    await importer.focus();
    const choosing = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await choosing).setFiles(jsonFile('brin.json', json));
    const preview = importPreview(page, `Import ${NAME}?`);
    await expect(preview).toBeVisible();
    await animationsSettled(page);
    await expectTrapped(page, preview);
    await escapeReturnsTo(page, preview, importer);
  });

  test('the Play tab: the HP sheet, from each of its ways in', async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);

    await gotoSheetTab(page, id, 'Play');
    // The trap is the sheet's own and every mode has the same controls, so one
    // walk covers it. With some twenty controls, four walks outran the test's
    // time on CI.
    const hpSheet = page.getByRole('dialog', { name: 'Hit points' });
    await checkDialog(page, page.getByRole('button', { name: 'Damage', exact: true }), hpSheet);
    // It has no trigger of its own, so focus goes back to whichever one opened it.
    for (const opener of [
      page.getByRole('button', { name: 'Heal', exact: true }),
      page.getByRole('button', { name: 'Temp HP', exact: true }),
      page.getByRole('button', { name: /hit points$/ }).filter({ hasText: '/' }),
    ]) {
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(hpSheet).toBeVisible();
      await animationsSettled(page);
      await escapeReturnsTo(page, hpSheet, opener);
    }
    // Digits and Backspace from the keyboard reach its amount, and Enter on
    // the confirm applies it.
    await page.getByRole('button', { name: 'Temp HP', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(hpSheet).toBeVisible();
    await animationsSettled(page);
    await page.keyboard.type('129');
    await page.keyboard.press('Backspace');
    const confirm = hpSheet.getByRole('button', { name: 'Set temp HP to 12' });
    await confirm.focus();
    await page.keyboard.press('Enter');
    await expect(hpSheet).toBeHidden();
    await expect(page.getByRole('button', { name: '+12 temp hit points' })).toBeFocused();
  });

  test('the Play tab: dice tray, history and long rest', async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);

    await gotoSheetTab(page, id, 'Play');
    await checkDialog(
      page,
      page.getByRole('button', { name: 'Dice tray' }),
      page.getByRole('dialog', { name: 'Dice' }),
    );
    // History is the overflow menu's first item: Enter opens the menu on it,
    // Enter again opens the drawer, and focus comes back to the menu button.
    const menuButton = sheetMenuButton(page);
    await menuButton.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'History' })).toBeFocused();
    await page.keyboard.press('Enter');
    const history = page.getByRole('dialog', { name: 'History' });
    await expect(history).toBeVisible();
    await animationsSettled(page);
    await expectTrapped(page, history);
    await escapeReturnsTo(page, history, menuButton);
    await checkDialog(
      page,
      page.getByRole('button', { name: 'Short rest', exact: true }),
      page.getByRole('dialog', { name: 'Short rest', exact: true }),
    );
    // A rule's sheet opens over the long rest's: Escape closes it alone and
    // hands focus back to its chip, and the rest's sheet still holds focus.
    const longRest = page.getByRole('dialog', { name: 'Long rest', exact: true });
    await checkDialog(
      page,
      page.getByRole('button', { name: 'Long rest', exact: true }),
      longRest,
      async () => {
        const chip = longRest.getByRole('button', { name: /^Long rest HP:/ });
        await chip.focus();
        await page.keyboard.press('Enter');
        const rule = page.getByRole('dialog', { name: 'HP on a long rest' });
        await expect(rule).toBeVisible();
        await animationsSettled(page);
        await expectTrapped(page, rule);
        await escapeReturnsTo(page, rule, chip);
        await expect(longRest).toBeVisible();
      },
    );
  });

  // The page's top scroll padding is the header's height, and the header's
  // own controls sit inside it. To the browser a focused one was behind the
  // header, so a focus that scrolls (the tray handing focus back to its button
  // as it closes, Shift+Tab into the header) centred it, and as the header
  // sticks the page jumped 384px every time. Large text makes the header tall
  // and hangs the menu's last items near the bottom of the screen. One test
  // per text size, as both in one ran near the time limit on a busy runner.
  for (const [text, css] of [
    ['default text', ''],
    ['text at 200%', 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`the Play tab scrolled down, ${text}: focus in the sticky header never moves the page`, async ({
      page,
    }) => {
      await gotoRosterSettled(page);
      // Forty spells, so the Play tab runs well past a screen.
      const id = await importCaster(
        page,
        Array.from({ length: 40 }, (_, i) => ({
          name: `Long Page Spell ${i + 1}`,
          source: 'E2EC',
        })),
      );
      const header = page.getByRole('banner');
      const opener = header.getByRole('button', { name: 'Dice tray' });
      const dice = page.getByRole('dialog', { name: 'Dice' });
      const menuButton = sheetMenuButton(page);
      // Every item, the checkbox above Delete on Play included.
      const items = page.getByRole('menu').locator('[role="menuitem"], [role="menuitemcheckbox"]');
      const at = 800;
      const scrollY = () => page.evaluate(() => window.scrollY);
      const scrollTo = async (y: number) => {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await expect.poll(scrollY).toBe(y);
      };
      const focusQuietly = (target: Locator) =>
        target.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));

      await gotoSheetTab(page, id, 'Play');
      if (css !== '') await page.addStyleTag({ content: css });
      await animationsSettled(page);
      await scrollTo(at);
      const stays = async (when: string) => expect(await scrollY(), `${text}: ${when}`).toBe(at);

      // The tray, opened and closed from the keyboard (its button focused as
      // a click leaves it), then by a pointer (the button, then the scrim
      // above the tray), then by a test's click, which first scrolls the
      // button into view.
      await focusQuietly(opener);
      for (const [how, open, close] of [
        ['the keyboard', () => page.keyboard.press('Enter'), () => page.keyboard.press('Escape')],
        [
          'a pointer',
          async () => {
            const box = await opener.boundingBox();
            if (box === null) throw new Error('The dice button is not drawn');
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          },
          async () => {
            const box = await dice.boundingBox();
            if (box === null) throw new Error('The tray is not drawn');
            await page.mouse.click(box.x + box.width / 2, box.y / 2);
          },
        ],
        ['a test click', () => opener.click(), () => page.keyboard.press('Escape')],
      ] as const) {
        await open();
        await expect(dice).toBeVisible();
        await expect
          .poll(async () => (await focusIn(dice)).at, {
            message: `${text}, ${how}: focus moved into the tray`,
          })
          .not.toBeNull();
        await stays(`tray opened by ${how}`);
        await animationsSettled(page);
        await close();
        await expect(dice).toBeHidden();
        await expect
          .poll(() => isFocused(opener), { message: `${text}, ${how}: focus back on the button` })
          .toBe(true);
        await stays(`tray closed by ${how}`);
      }

      // Shift+Tab from the page up into the header, to the dice button.
      await focusQuietly(page.locator('main').getByRole('button').first());
      for (let i = 0; i < 30 && !(await isFocused(opener)); i++) {
        await page.keyboard.press('Shift+Tab');
        await stays(`Shift+Tab x${i + 1}, to ${await describeFocus(page)}`);
      }
      await expect(opener).toBeFocused();

      // The overflow menu hangs from the header: Down walks it from the top,
      // Up opens it on its last item, the lowest on screen.
      await focusQuietly(menuButton);
      await page.keyboard.press('ArrowDown');
      await expect(items.first()).toBeFocused();
      await stays('menu opened on its first item');
      for (let i = 1; i < (await items.count()); i++) {
        await page.keyboard.press('ArrowDown');
        await expect(items.nth(i)).toBeFocused();
        await stays(`menu item ${i + 1}`);
      }
      await page.keyboard.press('Escape');
      await expect(menuButton).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(items.last()).toBeFocused();
      await stays('menu opened on its last item');
      await page.keyboard.press('Escape');
      await expect(menuButton).toBeFocused();

      // The page's own controls still clear the header: a spell 20px under
      // it, scrolled into view while focus rests on the dice button (as a
      // script or a test's click does), and then given focus.
      const spell = page
        .locator('main')
        .getByRole('button', { name: 'Long Page Spell 20', exact: true });
      const headerBottom = await header.evaluate((el) => el.getBoundingClientRect().bottom);
      const spellTop = () => spell.evaluate((el) => el.getBoundingClientRect().top);
      const underHeader = async () => {
        await scrollTo(Math.round((await spellTop()) + (await scrollY()) - headerBottom + 20));
        expect(await spellTop(), `${text}: the spell starts under the header`).toBeLessThan(
          headerBottom,
        );
      };
      await underHeader();
      await focusQuietly(opener);
      await spell.scrollIntoViewIfNeeded();
      expect(
        await spellTop(),
        `${text}: the spell, scrolled to, clears the header`,
      ).toBeGreaterThanOrEqual(headerBottom - 1);
      await expect(opener).toBeFocused();
      await underHeader();
      await spell.focus();
      expect(
        await spellTop(),
        `${text}: the spell, focused from the header, clears it`,
      ).toBeGreaterThanOrEqual(headerBottom - 1);
    });
  }

  // The HP button (Play tab round 2, PR 20) shows once the page is scrolled
  // past the HP card: in the header before the dice button from 640px, and at
  // the start of the condition strip on a phone, after the header's own
  // controls. Tab reaches it where it sits, Enter opens the HP sheet, and
  // Escape hands focus back to it, with the page left where it was.
  for (const [screen, viewport, previous, next] of [
    [
      'a desktop window',
      { width: 800, height: 600 },
      (page: Page) => page.getByRole('banner').getByRole('link', { name: /^Back to/ }),
      (page: Page) => page.getByRole('banner').getByRole('button', { name: 'Dice tray' }),
    ],
    [
      'a phone',
      { width: 412, height: 839 },
      (page: Page) => sheetMenuButton(page),
      (page: Page) =>
        page.getByRole('list', { name: 'Active effects' }).getByRole('button').first(),
    ],
  ] as const) {
    test(`the Play tab scrolled past the HP card, on ${screen}: the HP button by Tab, Enter and Escape`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await gotoRosterSettled(page);
      const id = await importCaster(
        page,
        Array.from({ length: 40 }, (_, i) => ({
          name: `Long Page Spell ${i + 1}`,
          source: 'E2EC',
        })),
      );
      const hp = page.getByRole('banner').getByRole('button', { name: /^HP \d+ of \d+/ });
      const hpSheet = page.getByRole('dialog', { name: 'Hit points' });
      const scrollY = () => page.evaluate(() => window.scrollY);

      await gotoSheetTab(page, id, 'Play');
      await animationsSettled(page);
      await expect(hp).toBeHidden();
      await page.evaluate(() => window.scrollTo(0, 1200));
      await expect.poll(scrollY).toBe(1200);
      await expect(hp).toBeVisible();
      await animationsSettled(page);

      await previous(page).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await page.keyboard.press('Tab');
      await expect(hp, `${screen}: Tab after the control before it`).toBeFocused();
      expect(await scrollY(), `${screen}: Tab to the HP button`).toBe(1200);
      await page.keyboard.press('Tab');
      await expect(next(page), `${screen}: Tab past the HP button`).toBeFocused();

      await page.keyboard.press('Shift+Tab');
      await expect(hp).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(hpSheet).toBeVisible();
      await expect(hpSheet.getByText('Enter an amount')).toBeVisible();
      await animationsSettled(page);
      await escapeReturnsTo(page, hpSheet, hp);
      expect(await scrollY(), `${screen}: the HP sheet opened and closed`).toBe(1200);
    });
  }

  test("the condition strip: its picker, a condition's rules, and removing one", async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);

    await gotoSheetTab(page, id, 'Play');
    const add = page.getByRole('button', { name: 'Add an effect', exact: true });
    const picker = page.getByRole('dialog', { name: 'Effects' });
    await checkDialog(page, add, picker);

    // Two conditions on from the picker, by keyboard alone.
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(picker).toBeVisible();
    await animationsSettled(page);
    for (const name of ['Poisoned', 'Prone']) {
      const toggle = picker.getByRole('button', { name, exact: true });
      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }
    // Exhaustion up to 6 and back to 0: the press that reaches a limit keeps
    // focus on its button, which says it goes no further.
    for (const [name, level] of [
      ['Increase exhaustion', '6 / 6'],
      ['Decrease exhaustion', '0 / 6'],
    ] as const) {
      const step = picker.getByRole('button', { name });
      await step.focus();
      for (let i = 0; i < 6; i++) await page.keyboard.press('Enter');
      await expect(picker.getByText(level)).toBeVisible();
      await expect(step).toBeFocused();
      await expect(step).toHaveAttribute('aria-disabled', 'true');
    }
    await escapeReturnsTo(page, picker, add);

    const strip = page.getByRole('list', { name: 'Active effects' });
    await checkDialog(
      page,
      strip.getByRole('button', { name: 'Poisoned', exact: true }),
      page.getByRole('dialog', { name: 'Poisoned' }),
    );

    // The picker again, led by On you now. A chip's x ends it and keeps
    // focus, as Put back; Enter again puts it back, once a double press
    // could no longer be the x's (each press until then is ignored).
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(picker).toBeVisible();
    await animationsSettled(page);
    const poisoned = picker
      .getByRole('list', { name: 'On you now' })
      .getByRole('listitem')
      .filter({ hasText: 'Poisoned' })
      .getByRole('button');
    await poisoned.focus();
    await page.keyboard.press('Enter');
    await expect(poisoned).toHaveAttribute('aria-label', 'Put back Poisoned');
    await expect(poisoned).toBeFocused();
    await expect(async () => {
      if ((await poisoned.getAttribute('aria-label')) === 'Put back Poisoned') {
        await page.keyboard.press('Enter');
      }
      await expect(poisoned).toHaveAttribute('aria-label', 'Remove Poisoned', { timeout: 250 });
    }).toPass();
    await expect(poisoned).toBeFocused();

    // Browse all opens its page with focus on its title, and Back puts focus
    // on Browse all again.
    const browseAll = picker.getByRole('button', { name: /^Browse all \d+$/ });
    await browseAll.focus();
    await page.keyboard.press('Enter');
    await expect(picker.getByRole('heading', { name: 'For attacks and damage' })).toBeFocused();
    await picker.getByRole('button', { name: 'Effects', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(browseAll).toBeFocused();
    await escapeReturnsTo(page, picker, add);

    // Removing a chip puts focus on the chip that takes its place, and the
    // last one's going puts it on the add chip.
    await strip.getByRole('button', { name: 'Remove Poisoned' }).focus();
    await page.keyboard.press('Enter');
    await expect(strip.getByRole('button', { name: 'Remove Prone' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(strip).toBeHidden();
    await expect(add).toBeFocused();
  });

  test('the info sheets, and Add item', async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);

    await gotoSheetTab(page, id, 'Stats');
    await checkDialog(
      page,
      page.getByRole('button', { name: /^STR score \d+.*: breakdown$/ }),
      page.getByRole('dialog', { name: 'STR score' }),
    );

    // Deferred until first used (SheetStandIn): the press mounts the sheet
    // with a new trigger, which is where focus must come back to.
    await gotoSheetTab(page, id, 'Build');
    await checkDialog(
      page,
      page.getByRole('button', { name: 'Fighter details' }),
      page.getByRole('dialog', { name: 'Fighter' }),
    );

    // Its first control is the search box, and with a keyboard (a fine
    // pointer) that is where focus lands. A touch screen focuses the sheet
    // instead, so its keyboard does not cover the list (a unit test).
    await gotoSheetTab(page, id, 'Items');
    const addItem = page.getByRole('dialog', { name: 'Add item' });
    await checkDialog(page, page.getByRole('button', { name: 'Add item' }), addItem, async () => {
      await expect(addItem.getByRole('textbox', { name: 'Search items' })).toBeFocused();
    });
  });

  test('workshop: the Import sheet and the preview it opens', async ({ page }) => {
    await gotoRosterSettled(page);
    await page.goto('/workshop?shelf=collections');
    const importLink = page.getByRole('link', { name: 'Import a file or a link', exact: true });
    const sheet = page.getByRole('dialog', { name: 'Import', exact: true });
    await checkDialog(page, importLink, sheet);

    // A file chosen and read by keyboard. The sheet gives way to the preview,
    // which has no opener of its own: Escape gives focus to the way in.
    await importLink.focus();
    await page.keyboard.press('Enter');
    await expect(sheet).toBeVisible();
    await animationsSettled(page);
    await sheet.getByRole('button', { name: 'Choose a file', exact: true }).focus();
    const choosing = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await choosing).setFiles(HOMEBREW);
    await sheet.getByRole('button', { name: 'Read it', exact: true }).focus();
    await page.keyboard.press('Enter');
    const preview = importPreview(page, 'Import "key-brew.json"?');
    await expect(preview).toBeVisible();
    await animationsSettled(page);
    await expectTrapped(page, preview);
    await escapeReturnsTo(page, preview, importLink);
  });
});

test.describe('keyboard: pages', () => {
  test.beforeEach(async ({ page }) => {
    await skipOfflineReadyNotice(page);
  });

  test('the roster: Tab reaches its actions, and Enter uses them', async ({ page }) => {
    await gotoRosterSettled(page);
    await focusPageStart(page);
    await tabTo(page, newCharacterButton(page));
    await page.keyboard.press('Enter');
    const how = newCharacterSheet(page);
    await expect(how).toBeVisible();
    await tabTo(page, how.getByRole('button', { name: /^Blank sheet/ }), 10);
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/c\/[^/]+\/build$/);

    await gotoRoster(page);
    await focusPageStart(page);
    // In reading order: import in the header, the character, its actions,
    // then the way to add one.
    await tabTo(page, importButton(page));
    await tabTo(page, characterLink(page, 'New hero'));
    await tabTo(page, page.getByRole('button', { name: 'Actions for New hero' }));
    await tabTo(page, newCharacterButton(page));

    await focusPageStart(page);
    await tabTo(page, characterLink(page, 'New hero'));
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/c\/[^/]+$/);
    await expect(page.getByRole('heading', { level: 1, name: 'New hero' })).toBeVisible();
  });

  test('the library: search, a type list and a detail page', async ({ page }) => {
    await gotoRosterSettled(page);
    await page.goto('/library');
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
    await focusPageStart(page);
    await tabTo(page, page.getByLabel('Search everything'));
    await page.keyboard.type('fire');
    const hit = page.getByRole('main').getByRole('link', { name: /Fireball/ });
    await expect(hit).toBeVisible();
    await tabTo(page, hit, 10);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Fireball' })).toBeVisible();

    await page.goto('/library');
    await focusPageStart(page);
    await tabTo(page, page.getByRole('link', { name: /^Spells/ }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Spells' })).toBeVisible();
    await tabTo(page, page.getByLabel('Filter spells'));
    await tabTo(page, page.getByRole('main').getByRole('link', { name: /Fireball/ }));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Fireball' })).toBeVisible();
  });

  test('every page: the first Tab is Skip to content, and Enter goes past the bars', async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const id = await importCaster(page);
    for (const url of ['/', '/library', `/c/${id}`]) {
      await page.goto(url);
      const main = page.getByRole('main');
      await expect(main).toBeVisible();
      await focusPageStart(page);
      await page.keyboard.press('Tab');
      const skip = page.getByRole('button', { name: 'Skip to content' });
      await expect(skip, url).toBeFocused();
      await expect(skip, url).toBeInViewport();
      await page.keyboard.press('Enter');
      await expect(main, url).toBeFocused();
      // Tab carries on from inside the page, not from the bars or the header.
      await page.keyboard.press('Tab');
      expect(
        await main.evaluate((el) => el.contains(document.activeElement)),
        `${url}: Tab after the skip moved to ${await describeFocus(page)}`,
      ).toBe(true);
    }
  });

  test('the sheet: every tab, in order, by Tab and Enter', async ({ page }) => {
    await gotoRosterSettled(page);
    // A caster, so Spells is in the bar too.
    const id = await importCaster(page);
    await gotoSheetTab(page, id, 'Play');
    const bar = page.getByRole('navigation', { name: 'Character sheet' });
    const labels = Object.keys(SHEET_TABS) as SheetTab[];

    // The bar comes straight after the header, before the tab's own controls:
    // it sat after them once, 66 presses away on a level 1 Play tab.
    await focusPageStart(page);
    await tabTo(page, bar.getByRole('link', { name: labels[0], exact: true }), 12);
    for (const label of labels.slice(1)) {
      // The next tab is the very next stop, and Enter opens it.
      await page.keyboard.press('Tab');
      const tab = bar.getByRole('link', { name: label, exact: true });
      if (!(await isFocused(tab))) {
        throw new Error(`Tab moved to ${await describeFocus(page)}, not the ${label} tab`);
      }
      await page.keyboard.press('Enter');
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await expect(page).toHaveURL(new RegExp(`/c/${id}${SHEET_TABS[label]}$`));
    }
  });

  test('the sheet header: Edit, Back from Build, and the overflow menu', async ({ page }) => {
    await gotoRosterSettled(page);
    const id = await createBlankCharacter(page);
    await gotoSheetTab(page, id, 'Stats');
    const back = page.getByRole('banner').getByRole('link', { name: /^Back to/ });
    const dice = page.getByRole('banner').getByRole('button', { name: 'Dice tray' });
    const menuButton = sheetMenuButton(page);

    // Back, Dice tray, Edit and the menu button, in that order.
    await focusPageStart(page);
    await tabTo(page, back);
    await page.keyboard.press('Tab');
    await expect(dice).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(editLink(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(menuButton).toBeFocused();

    // Edit opens Build; Back there returns to the tab it was opened from.
    await editLink(page).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/c/${id}/build$`));
    await expect(back).toHaveAccessibleName('Back to Stats');
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/c/${id}/stats$`));

    // The menu: Down opens it on the first item, the arrows go round, and
    // Escape closes it with focus back on its button.
    const item = (name: string) => page.getByRole('menuitem', { name });
    await menuButton.focus();
    await page.keyboard.press('ArrowDown');
    await expect(item('History')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('Duplicate')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('Print')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('Export')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('Delete')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(item('History')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(menuButton).toBeFocused();

    // Space opens it too, and Tab closes it and moves on to the control after
    // the menu button, as Tab from the button itself does: focus is not lost.
    await page.keyboard.press('Tab');
    const moved = await page.evaluate(() => {
      const after = document.activeElement;
      after?.setAttribute('data-after-menu', '');
      return after !== null && after !== document.body;
    });
    expect(moved).toBe(true);
    await menuButton.focus();
    await page.keyboard.press('Space');
    await expect(item('History')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(page.locator('[data-after-menu]')).toBeFocused();

    // Delete keeps its confirmation, and backing out of it returns focus to
    // the menu button, with the character still here.
    await menuButton.focus();
    await page.keyboard.press('ArrowUp');
    await expect(item('Delete')).toBeFocused();
    await page.keyboard.press('Enter');
    const confirm = page.getByRole('dialog', { name: 'Delete New hero?' });
    await expect(confirm).toBeVisible();
    await animationsSettled(page);
    await expectTrapped(page, confirm);
    await escapeReturnsTo(page, confirm, menuButton);
    await expect(page).toHaveURL(new RegExp(`/c/${id}/stats$`));
  });

  // Plan PR 17: reorder mode by keyboard alone. The menu item starts it with
  // focus on the banner's heading; a move keeps focus on the button pressed
  // (on the other one once the card reaches an end), though the card's
  // section moved in the page; Done gives focus back to the menu button.
  test('the Play tab: cards reordered by keyboard alone, focus kept through each move', async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    const id = await importCaster(page, [], 1);
    await gotoSheetTab(page, id, 'Play');
    const menuButton = sheetMenuButton(page);
    await menuButton.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('r');
    const item = page.getByRole('menuitemcheckbox', { name: 'Reorder cards' });
    await expect(item).toBeFocused();
    await page.keyboard.press('Enter');
    const heading = page.getByRole('heading', { name: 'Reorder cards', exact: true });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();

    const titles = () =>
      page
        .locator('h2 > button[aria-expanded]')
        .evaluateAll((bs) => bs.map((b) => b.querySelector('span')?.textContent ?? ''));
    const before = await titles();
    expect(before.length, 'cards to move').toBeGreaterThan(2);
    const [first, second, third] = before as [string, string, string];
    const move = (title: string, way: 'up' | 'down') =>
      page.getByRole('button', { name: `Move ${title} ${way}`, exact: true });

    // The third card up: second now, and focus stays on its Move up.
    await move(third, 'up').focus();
    await page.keyboard.press('Enter');
    await expect.poll(titles).toEqual([first, third, second, ...before.slice(3)]);
    await expect(move(third, 'up')).toBeFocused();
    // Up again, with Space: first now, so focus goes to its Move down.
    await page.keyboard.press('Space');
    await expect.poll(titles).toEqual([third, first, second, ...before.slice(3)]);
    await expect(move(third, 'down')).toBeFocused();
    await expect(move(third, 'up')).toHaveAttribute('aria-disabled', 'true');
    // And down, focus staying on Move down.
    await page.keyboard.press('Enter');
    await expect.poll(titles).toEqual([first, third, second, ...before.slice(3)]);
    await expect(move(third, 'down')).toBeFocused();

    // Done ends the mode, with focus back on the menu button.
    const done = page.getByRole('button', { name: 'Done', exact: true });
    await done.focus();
    await page.keyboard.press('Enter');
    await expect(menuButton).toBeFocused();
    await expect(page.getByRole('button', { name: /^Move / })).toHaveCount(0);
    await expect(heading).toHaveCount(0);
  });

  // A Play card's heading sticks under the sheet header while any of the card
  // is in view, and leaves with the card's foot, so a long card folds from
  // wherever it is read. Focus in the card clears the stuck heading as well
  // as the header (2.4.11), and a fold from a stuck heading leaves it where
  // it was, focused, rather than at the card's top far above.
  for (const [text, css] of [
    ['default text', ''],
    ['text at 200%', 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`the Play tab, ${text}: a card's heading sticks while the card is in view, and folds from there`, async ({
      page,
    }) => {
      await gotoRosterSettled(page);
      const id = await importCaster(
        page,
        Array.from({ length: 40 }, (_, i) => ({
          name: `Long Page Spell ${i + 1}`,
          source: 'E2EC',
        })),
      );
      await gotoSheetTab(page, id, 'Play');
      if (css !== '') await page.addStyleTag({ content: css });
      await animationsSettled(page);
      const header = page.getByRole('banner');
      const section = page.locator('#play-spellcasting');
      const row = section.locator('[data-play-heading]');
      const fold = row.locator('h2 > button');
      // Viewport coordinates.
      const box = (target: Locator) =>
        target.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        });
      const headerBottom = (await box(header)).bottom;
      const scrollY = () => page.evaluate(() => window.scrollY);
      // Scrolls so the card's top is `by` px above the header's foot.
      const scrollPast = async (by: number) => {
        const y = Math.round((await box(section)).top + (await scrollY()) - headerBottom + by);
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await expect.poll(scrollY).toBe(y);
      };

      // Partway down the card: the heading sits at the header's foot.
      await scrollPast(600);
      // Within 1px: the sticky top is the header's whole-pixel offsetHeight.
      expect(
        Math.abs((await box(row)).top - headerBottom),
        `${text}: stuck at the header's foot`,
      ).toBeLessThanOrEqual(1);
      await expect(fold).toBeInViewport();

      // Shift+Tab up through the spells, from one tucked under the stuck
      // heading: each one focused is scrolled clear of it.
      const spell = section.getByRole('button', { name: 'Long Page Spell 30', exact: true });
      // The spell's top 5px under the heading's top, at the header's foot.
      await scrollPast((await box(spell)).top - (await box(section)).top - 5);
      expect((await box(spell)).top, `${text}: the spell starts under the heading`).toBeLessThan(
        (await box(row)).bottom,
      );
      const from = await scrollY();
      await spell.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Shift+Tab');
        await expectFocusShown(page);
        const focused = await page.evaluate(
          () => document.activeElement?.getBoundingClientRect().top ?? 0,
        );
        const rowBottom = (await box(row)).bottom;
        if (await row.evaluate((el) => !el.contains(document.activeElement))) {
          expect(
            focused,
            `${text}: Shift+Tab x${i + 1}, ${await describeFocus(page)} clears the heading`,
          ).toBeGreaterThanOrEqual(rowBottom - 1);
        }
      }
      expect(await scrollY(), `${text}: Shift+Tab scrolled the page up`).toBeLessThan(from);
      // A spell partly in sight, its top under the heading, focused as a
      // script or a click does: scrolled down clear of the heading, where
      // the header's scroll padding alone would leave it as it is.
      const tucked = section.getByRole('button', { name: 'Long Page Spell 20', exact: true });
      await scrollPast((await box(tucked)).top - (await box(section)).top - 5);
      expect((await box(tucked)).top, `${text}: spell 20 starts under the heading`).toBeLessThan(
        (await box(row)).bottom,
      );
      await tucked.focus();
      expect(
        (await box(tucked)).top,
        `${text}: spell 20, focused, clears the heading`,
      ).toBeGreaterThanOrEqual((await box(row)).bottom - 1);

      // At the card's foot the heading leaves with it. Spellcasting is the last
      // card, so the page gets room below for its foot to pass the header.
      await page.addStyleTag({ content: 'main { padding-bottom: 200vh !important; }' });
      const { bottom } = await box(section);
      await scrollPast(bottom - (await box(section)).top - 4);
      expect((await box(row)).top, `${text}: gone up with the card's foot`).toBeLessThan(
        headerBottom,
      );

      // Folded from partway down: the heading stays put, focused and in view.
      await scrollPast(600);
      const stuckAt = (await box(row)).top;
      await fold.focus();
      await page.keyboard.press('Enter');
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await expect(fold).toBeFocused();
      await expect(fold).toBeInViewport();
      expect(
        Math.abs((await box(row)).top - stuckAt),
        `${text}: the folded heading stays put`,
      ).toBeLessThanOrEqual(1);
      await expectFocusShown(page);
      // And opened again, from where it is now.
      await page.keyboard.press('Enter');
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await expect(fold).toBeInViewport();
    });
  }

  // Build's change bar and Items' Undo bar stick under the header, and the
  // page's top scroll padding counts them too, so their own controls sit
  // inside it. A focus that scrolls (an Undo offer taking focus as the row it
  // replaces goes, the bar's status after Undo, Tab into the bar) centred the
  // control in the rest of the screen, and as the bar sticks the page jumped
  // about 300px every time. On a short screen the header scrolls away; Items'
  // bar still sticks, at the top, and Build's scrolls with the page.
  for (const [screen, viewport] of [
    ['a desktop', { width: 1280, height: 720 }],
    ['a short screen', { width: 667, height: 375 }],
  ] as const) {
    test(`Build and Items scrolled down, on ${screen}: focus in the bar under the header never moves the page while it sticks`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await gotoRosterSettled(page);
      const id = await importCaster(page, [], 40);
      const at = 800;
      const scrollY = () => page.evaluate(() => window.scrollY);
      const scrollTo = async (y: number) => {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await expect.poll(scrollY).toBe(y);
      };
      const stays = async (when: string) => expect(await scrollY(), `${screen}: ${when}`).toBe(at);

      // Items: a removal at the top puts an Undo offer up, so the bar is in
      // place before the page is scrolled.
      await gotoSheetTab(page, id, 'Items');
      await animationsSettled(page);
      const menus = page.getByRole('button', { name: 'Options for Sunforged Longsword' });
      const remove = async (nth: number) => {
        await menus.nth(nth).click();
        const menu = page.getByRole('dialog', { name: 'Sunforged Longsword', exact: true });
        await menu.getByRole('button', { name: 'Remove', exact: true }).click();
      };
      const undo = page.getByRole('button', { name: 'Undo: Removed Sunforged Longsword' });
      await remove(0);
      await expect(undo).toBeFocused();
      await scrollTo(at);

      // Another from mid-screen: the new offer's Undo takes focus, then Undo
      // hands it to the bar's status line. The row above it holds still;
      // scrollY itself moves by the few pixels the bar loses as its line
      // changes, which scroll anchoring makes up.
      const middle = await menus.evaluateAll((buttons) => {
        const mid = window.innerHeight / 2;
        const gaps = buttons.map((b) => {
          const box = b.getBoundingClientRect();
          return Math.abs(box.top + box.height / 2 - mid);
        });
        return gaps.indexOf(Math.min(...gaps));
      });
      expect(middle, `${screen}: a row above the one removed`).toBeGreaterThan(0);
      const aboveTop = () => menus.nth(middle - 1).evaluate((el) => el.getBoundingClientRect().top);
      const was = await aboveTop();
      const holds = async (when: string) =>
        expect(await aboveTop(), `${screen}: ${when}`).toBeCloseTo(was, 0);
      await remove(middle);
      await expect(undo).toBeFocused();
      await holds('an Undo offer took focus');
      // Shifted by the bar's own height, not the header's as well, which
      // under a tall header (large text) would pass the foot sooner.
      const shift = await undo.evaluate((el) => ({
        margin: getComputedStyle(el).scrollMarginTop,
        bar: (el.closest('[data-sheet-bar]') as HTMLElement | null)?.offsetHeight,
      }));
      expect(shift.margin, `${screen}: the Undo button's shift`).toBe(`-${shift.bar}px`);
      await page.keyboard.press('Enter');
      const status = page
        .getByRole('status')
        .filter({ hasText: 'Undone: Removed Sunforged Longsword' });
      await expect(status).toBeFocused();
      await holds('Undo handed focus to the status line');

      // The page's own controls still clear the bar: a row's menu button 20px
      // under it, given focus.
      const barBottom = await status.evaluate(
        (el) => el.parentElement?.getBoundingClientRect().bottom ?? 0,
      );
      const menu = menus.nth(middle + 2);
      const menuTop = () => menu.evaluate((el) => el.getBoundingClientRect().top);
      await scrollTo(Math.round((await menuTop()) + (await scrollY()) - barBottom + 20));
      expect(await menuTop(), `${screen}: the row starts under the bar`).toBeLessThan(barBottom);
      await menu.focus();
      expect(await menuTop(), `${screen}: the row, focused, clears the bar`).toBeGreaterThanOrEqual(
        barBottom - 1,
      );

      // Build: a change to a score shows on the change bar, with Dismiss.
      await gotoSheetTab(page, id, 'Build');
      await animationsSettled(page);
      await page.getByText('Abilities', { exact: true }).click();
      await page.getByRole('button', { name: 'Decrease DEX' }).click();
      const dismiss = page.getByRole('button', { name: 'Dismiss stat changes' });
      await expect(dismiss).toBeVisible();
      await scrollTo(at);
      await dismiss.focus();
      if (viewport.height > 500) await stays('focus on Dismiss');
      else {
        // Here Build's bar scrolls with the page, and focus still scrolls
        // back up to it, as before.
        await expect.poll(scrollY, `${screen}: focus scrolls back to Dismiss`).toBeLessThan(at);
        await expect(dismiss).toBeInViewport();
      }
    });
  }

  test('the Workshop editor: a feat named, given a card and saved by keyboard alone', async ({
    page,
  }) => {
    await gotoRosterSettled(page);
    await page.goto('/workshop/new/feat');
    const name = page.getByRole('textbox', { name: 'Name', exact: true });
    await expect(name).toBeVisible();
    await animationsSettled(page);

    // Name, then a card's button, then Save, in that order, each showing its
    // focus. Save cannot be used until the feat has a name, so the name is
    // typed before Tab goes looking for it.
    await focusPageStart(page);
    await tabTo(page, name);
    await expectFocusShown(page);
    await page.keyboard.type('Key Gift');
    const speed = page.getByRole('button', { name: 'Speed', exact: true });
    await tabTo(page, speed);
    await expectFocusShown(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: /^Remove .* to your Speed$/ })).toBeVisible();
    // The card is added without dropping focus to the page, which would send
    // the next Tab back to the top.
    expect(await describeFocus(page), 'focus after adding the card').not.toBe('nothing');

    const save = page.getByRole('button', { name: 'Save', exact: true });
    await tabTo(page, save);
    await expectFocusShown(page);
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/workshop\/edit\/feat\//);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Key Gift', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Remove .* to your Speed$/ })).toBeVisible();
  });
});

/** Where focus was at one step of the list walk. */
interface Step {
  name: string;
  inList: boolean;
  inView: boolean;
  /** Rows the list had rendered at that step. */
  rendered: number;
  /** The focused row's `aria-posinset` and `aria-setsize`. */
  posinset: string | null;
  setsize: string | null;
}

declare global {
  interface Window {
    walk?: Step[];
    recordFocus?: () => void;
  }
}

/** Spells enough that, virtualized, most rows are not rendered at once. */
const MANY = 150;

/**
 * At most this many rows rendered at any step: a desktop window holds about
 * 15 rows, the overscan adds 10 on each side, and the focused row and its
 * neighbours can be pinned on top. Every row (150) means it does not window.
 */
const ROW_CAP = 60;

test.describe('keyboard: the virtualized list', () => {
  test('Tab walks a long list end to end, each row rendered and in view', async ({
    page,
    mirror,
  }) => {
    // VirtualList renders only the rows near the window's scroll position
    // (with an overscan of 10), so a row Tab is about to reach may not exist
    // yet. Each press must land on the next row, drawn and on screen (inside
    // the list's box and the window), with the list still windowed and the
    // row saying its place in the whole list. The list has no arrow-key
    // navigation, which docs/a11y-audit.md records.
    mirror.setBodies(() => manySpells(MANY));
    await skipOfflineReadyNotice(page);
    await gotoRosterSettled(page);
    await page.goto('/library/spell');
    const main = page.getByRole('main');
    await expect(main.getByText(String(MANY), { exact: true })).toBeVisible();
    const rows = main.locator('a[href^="/library/spell/"]');

    await tabTo(page, rows.first());
    // Each row is recorded in the page as the next Tab goes down, before
    // focus moves on (so after the browser has scrolled it into view), and
    // read back once: one round trip per press instead of two.
    await page.evaluate(() => {
      const seen: Step[] = [];
      window.walk = seen;
      const record = () => {
        const el = document.activeElement as HTMLElement;
        const list = el.closest('[data-virtual-list]');
        const item = el.closest('[data-virtual-list] > li');
        const row = el.getBoundingClientRect();
        const box = list?.getBoundingClientRect() ?? row;
        const top = Math.max(box.top, 0);
        const bottom = Math.min(box.bottom, window.innerHeight);
        seen.push({
          name: `${el.tagName.toLowerCase()} "${el.textContent ?? ''}"`,
          inList: list !== null,
          inView: row.top >= top - 1 && row.bottom <= bottom + 1,
          rendered: list?.querySelectorAll(':scope > li').length ?? 0,
          posinset: item?.getAttribute('aria-posinset') ?? null,
          setsize: item?.getAttribute('aria-setsize') ?? null,
        });
      };
      document.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Tab') record();
        },
        { capture: true },
      );
      window.recordFocus = record;
    });
    for (let i = 1; i < MANY; i++) await page.keyboard.press('Tab');
    // And back up a screenful and more with Shift+Tab.
    for (let i = 0; i < 30; i++) await page.keyboard.press('Shift+Tab');
    const walk = await page.evaluate(() => {
      window.recordFocus?.();
      return window.walk ?? [];
    });

    const order = [
      ...Array.from({ length: MANY }, (_, i) => i + 1),
      ...Array.from({ length: 30 }, (_, i) => MANY - 1 - i),
    ];
    expect(walk).toHaveLength(order.length);
    order.forEach((n, step) => {
      const want = spellName(n);
      const at = walk[step] as Step;
      const where = `step ${step + 1}: row ${want} has focus, not ${at.name}`;
      expect(at.inList, where).toBe(true);
      expect(at.name.startsWith(`a "${want}`), where).toBe(true);
      expect(at.inView, `step ${step + 1}: ${want} is scrolled into view`).toBe(true);
      expect(at.rendered, `step ${step + 1}: rows rendered`).toBeLessThanOrEqual(ROW_CAP);
      expect([at.posinset, at.setsize], `step ${step + 1}: ${want} is ${n} of ${MANY}`).toEqual([
        String(n),
        String(MANY),
      ]);
    });
  });
});
