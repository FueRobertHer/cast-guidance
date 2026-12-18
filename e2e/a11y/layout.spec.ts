import type { Locator, Page } from '@playwright/test';
import { CONDITIONS } from '../../src/play/conditionEffects.ts';
import { casterFile } from '../fixtures/caster.ts';
import { jsonFile } from '../fixtures/characterFile.ts';
import { manySpells } from '../fixtures/manySpells.ts';
import {
  animationsSettled,
  answerImportPreview,
  characterLink,
  createBlankCharacter,
  editLink,
  gettingStartedCard,
  gettingStartedDismiss,
  gotoRoster,
  gotoRosterSettled,
  gotoSheetTab,
  importButton,
  importCharacterFile,
  importHomebrewFile,
  keepGettingStarted,
  newCharacterButton,
  SHEET_PAGES,
  type SheetPage,
  sheetMenuButton,
  skipOfflineReadyNotice,
} from '../support/app.ts';
import { getCharacter } from '../support/idb.ts';
import { expect, test } from '../support/test.ts';

/**
 * Layout under the conditions WCAG asks a page to survive (A11Y-003), the
 * automated half of the zoom, text size and landscape checks in
 * docs/a11y-audit.md:
 * - reflow (1.4.10): at 320 by 640 CSS px no main route scrolls sideways;
 * - resize text (1.4.4): with the root font at 200%, the same, and each
 *   route's primary controls still whole on screen once scrolled to;
 * - landscape on a phone (851 by 393): the sheet header (not sticky at this
 *   height: it scrolls away) and the bottom tab bar leave its heading and
 *   content in sight, and a control that Tab or Shift+Tab moves to is never
 *   entirely hidden behind either (2.4.11).
 * Reduced motion has its own spec (`reduced-motion.spec.ts`).
 */

interface Route {
  name: string;
  /** Opens the route and waits for its main heading, or the sheet it opens. */
  open: (page: Page, id: string) => Promise<void>;
  /** The controls the page exists for, which must stay reachable. */
  primary: (page: Page) => Locator[];
  /**
   * Text that shares a row with controls and must keep room to be read at a
   * large text size: at least a quarter of the screen's width. A row that
   * only truncates can squeeze it to nothing and still scroll nowhere.
   */
  keepsRoom?: (page: Page) => Locator[];
  /**
   * A fixed panel the route opens (a sheet), whose content must stay inside
   * it: a fixed panel never widens the page, so the sideways check cannot
   * see past its edge.
   */
  panel?: (page: Page) => Locator;
}

async function gotoHeading(page: Page, url: string, heading: string | RegExp): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

const tabBar = (page: Page) => page.getByRole('navigation', { name: 'Character sheet' });

/** The Workshop home's shelves, each a button in its Shelf group. */
const WORKSHOP_SHELVES = ['Yours', 'Collections', 'Rules'] as const;
const shelfButton = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Shelf' }).getByRole('button', { name, exact: true });

const sheetTab = (tab: SheetPage): Route => ({
  name: `sheet ${tab}`,
  open: (page, id) => gotoSheetTab(page, id, tab),
  primary: (page) => [
    // Build is not in the tab bar: the header's Edit is its way in.
    ...(tab === 'Build' ? [] : [tabBar(page).getByRole('link', { name: tab, exact: true })]),
    page.getByRole('link', { name: 'Back to characters' }),
    editLink(page),
    sheetMenuButton(page),
    ...(tab === 'Play'
      ? [
          page.getByRole('button', { name: 'Dice tray' }),
          page.getByRole('button', { name: 'Long rest', exact: true }),
          // The effect strip's end, in the header's own row.
          stripEnd(page),
        ]
      : []),
  ],
  // The character's name, beside Back, Edit and the menu in the header.
  keepsRoom: (page) => [page.getByRole('heading', { level: 1 })],
});

/**
 * Puts the saving throws on Play, as Stats' "Show on Play" or the menu does:
 * one setting on this device, off until turned on.
 */
const showSavesOnPlay = (page: Page) =>
  page.evaluate(() => localStorage.setItem('cast-guidance:saves-on-play', '1'));

const ROUTES: Route[] = [
  {
    name: 'roster',
    open: (page) => gotoHeading(page, '/', 'Characters'),
    primary: (page) => [
      characterLink(page, 'New hero'),
      page.getByRole('button', { name: 'Actions for New hero' }),
      newCharacterButton(page),
      importButton(page),
    ],
    // The name, beside the actions button laid over its card.
    keepsRoom: (page) => [characterLink(page, 'New hero').getByText('New hero', { exact: true })],
  },
  {
    name: 'roster checklist',
    open: async (page) => {
      await keepGettingStarted(page);
      await gotoHeading(page, '/', 'Characters');
      await expect(gettingStartedCard(page)).toBeVisible();
    },
    primary: (page) => [
      gettingStartedDismiss(page),
      gettingStartedCard(page).getByRole('link', { name: 'Storage details' }),
    ],
    keepsRoom: (page) => [gettingStartedCard(page).getByRole('heading', { name: 'Works offline' })],
  },
  {
    name: 'library',
    open: (page) => gotoHeading(page, '/library', 'Library'),
    primary: (page) => [
      page.getByLabel('Search everything'),
      page.getByRole('link', { name: /^Spells/ }),
    ],
  },
  {
    name: 'library list',
    open: async (page) => {
      await gotoHeading(page, '/library/spell', 'Spells');
      await expect(page.getByRole('main').getByRole('link', { name: /Fireball/ })).toBeVisible();
    },
    primary: (page) => [
      page.getByLabel('Filter spells'),
      page.getByRole('main').getByRole('link', { name: /Fireball/ }),
    ],
  },
  {
    name: 'library detail',
    open: async (page) => {
      await gotoHeading(page, '/library/spell', 'Spells');
      await page
        .getByRole('main')
        .getByRole('link', { name: /Fireball/ })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Fireball' })).toBeVisible();
    },
    primary: (page) => [page.getByRole('button', { name: 'Back' })],
  },
  {
    name: 'workshop import',
    // The sheet is modal, so the page's heading under it is hidden from
    // role queries: the sheet itself says the route is open.
    open: async (page) => {
      await page.goto('/workshop?shelf=collections&import=');
      await expect(page.getByRole('dialog', { name: 'Import', exact: true })).toBeVisible();
    },
    primary: (page) => {
      const sheet = page.getByRole('dialog', { name: 'Import', exact: true });
      return [
        ...['A file', 'A link', 'Text'].map((name) =>
          sheet.getByRole('group', { name: 'Bring in' }).getByRole('button', { name, exact: true }),
        ),
        sheet.getByRole('button', { name: 'Choose a file', exact: true }),
        sheet.getByRole('button', { name: 'Read it', exact: true }),
      ];
    },
    panel: (page) => page.getByRole('dialog', { name: 'Import', exact: true }),
  },
  {
    name: 'workshop',
    open: async (page) => {
      await gotoHeading(page, '/workshop', 'Workshop');
      await expect(page.getByRole('heading', { level: 2, name: 'Make it yours' })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('link', { name: 'Make your own', exact: true }),
      page.getByRole('searchbox', { name: /^Search your content/ }),
      ...WORKSHOP_SHELVES.map((name) => shelfButton(page, name)),
      page.getByRole('link', { name: 'Import a file or a link', exact: true }),
    ],
  },
  {
    name: 'workshop collections',
    open: async (page) => {
      await gotoHeading(page, '/workshop?shelf=collections', 'Workshop');
      await expect(page.getByRole('link', { name: /^The books\s*,/ })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('link', { name: 'Import a file or a link', exact: true }),
      page.getByRole('link', { name: /^The books\s*,/ }),
    ],
  },
  {
    name: 'workshop rules',
    open: async (page) => {
      await gotoHeading(page, '/workshop?shelf=rules', 'Workshop');
      await expect(page.getByRole('link', { name: /^Critical hits/ })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('link', { name: /^Critical hits/ }),
      page.getByRole('link', { name: /^Guidance and Bardic Inspiration/ }),
    ],
  },
  {
    name: 'workshop rules page',
    open: (page) => gotoHeading(page, '/workshop/rules', 'Rules'),
    primary: (page) => [
      page.getByRole('button', { name: /^Critical hits/ }),
      page.getByRole('button', { name: 'Write a rule pack', exact: true }),
    ],
  },
  {
    name: 'workshop make your own',
    open: (page) => gotoHeading(page, '/workshop/new', 'Make your own'),
    primary: (page) => [page.getByRole('link', { name: 'Optional features', exact: true })],
  },
  {
    name: 'settings',
    open: (page) => gotoHeading(page, '/settings', 'Settings'),
    primary: (page) => [page.getByRole('button', { name: 'Check for data updates' })],
  },
  {
    name: 'creator',
    open: (page) => gotoHeading(page, '/create', /.+/),
    primary: (page) => [page.getByRole('button', { name: /^Next/ })],
  },
  {
    name: 'not found',
    open: (page) => gotoHeading(page, '/no-such-page', 'Page not found'),
    primary: () => [],
  },
  ...(Object.keys(SHEET_PAGES) as SheetPage[]).map(sheetTab),
  {
    ...sheetTab('Play'),
    name: 'sheet Play, saving throws on',
    open: async (page, id) => {
      await showSavesOnPlay(page);
      await gotoSheetTab(page, id, 'Play');
      await expect(page.getByRole('heading', { name: 'Saving throws' })).toBeVisible();
    },
    primary: (page) => [
      ...sheetTab('Play').primary(page),
      page.getByRole('button', { name: 'Hide saving throws' }),
    ],
  },
  {
    ...sheetTab('Spells'),
    name: 'sheet Spells, Choose',
    open: async (page, id) => {
      await gotoSheetTab(page, id, 'Spells');
      await page.getByRole('button', { name: 'Choose spells' }).click();
      await expect(
        page.getByRole('textbox', { name: /^Search .* spell list$/ }).first(),
      ).toBeVisible();
    },
  },
];

/** A character to open the sheet with, on a settled install. Returns its id. */
async function setUp(page: Page): Promise<string> {
  await skipOfflineReadyNotice(page);
  await gotoRosterSettled(page);
  return createBlankCharacter(page);
}

/**
 * A played character to open the sheet with: the caster (fixtures/caster.ts),
 * filled out with a long spell and its rolls, a prepared tag, a versatile
 * weapon and a choice to make. A blank character's tabs fit where a played
 * one's rows ran off the screen. Returns its id.
 */
async function setUpFilled(page: Page): Promise<string> {
  const blank = await getCharacter(page, await setUp(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'layout-caster';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
  await gotoRoster(page);
  await importCharacterFile(page, file);
  await answerImportPreview(page, previewTitle);
  return id;
}

/**
 * The filled caster with one resistance from an effect in play, so the HP
 * card's defenses chip names its type: bludgeoning, the longest of the 13.
 */
async function setUpWarded(page: Page): Promise<string> {
  const blank = await getCharacter(page, await setUp(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'layout-warded';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
  const json = JSON.parse(file.buffer.toString('utf8'));
  json.character.play.activeEffects = [
    { id: 'ward', name: 'Ward', parts: [{ kind: 'resist', damageType: 'bludgeoning' }] },
  ];
  await gotoRoster(page);
  await importCharacterFile(page, jsonFile(file.name, json));
  await answerImportPreview(page, previewTitle);
  return id;
}

/**
 * The effect strip's end: "Add an effect", or how many chips are out of sight
 * while some are.
 */
const stripEnd = (page: Page) =>
  page.getByRole('button', { name: /^(Add an effect|Effects, \d+ more not shown)$/ });

/**
 * Turns on `names` (and `exhaustion` levels of exhaustion) from the picker
 * behind Play's add chip, so the condition strip is drawn on every tab.
 */
async function addConditions(page: Page, id: string, names: string[], exhaustion = 0) {
  await gotoSheetTab(page, id, 'Play');
  await stripEnd(page).click();
  const picker = page.getByRole('dialog', { name: 'Effects' });
  await expect(picker).toBeVisible();
  for (const name of names) {
    const toggle = picker.getByRole('button', { name, exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  }
  for (let i = 0; i < exhaustion; i++) {
    await picker.getByRole('button', { name: 'Increase exhaustion' }).click();
  }
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
}

/**
 * How far the page is wider than its viewport, in CSS px (0 when it is not),
 * and the innermost elements that stick out past its right edge, for the
 * failure message.
 */
function sidewaysOverflow(page: Page): Promise<{ by: number; culprits: string[] }> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const out = [...document.body.querySelectorAll('*')].filter(
      (el) => el.getBoundingClientRect().right > root.clientWidth + 0.5,
    );
    const culprits = out
      .filter((el) => !out.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 30) ?? ''}"`);
    return { by: Math.max(0, root.scrollWidth - root.clientWidth), culprits };
  });
}

/** Opens every fold (`<details>`), so what is collapsed by default is measured too. */
async function openFolds(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const fold of document.querySelectorAll('details')) fold.open = true;
  });
}

async function expectNoSidewaysScroll(page: Page, route: Route): Promise<void> {
  const { by, culprits } = await sidewaysOverflow(page);
  expect(by, `${route.name} scrolls sideways, past: ${culprits.join(', ')}`).toBe(0);
  const panel = route.panel?.(page);
  if (panel !== undefined) {
    expect(await pastRightEdge(panel), `${route.name}: past its panel`).toEqual([]);
  }
}

// In two tests each, so neither runs near the timeout under load.
const SHEET = ROUTES.filter((r) => r.name.startsWith('sheet '));
const PAGES = ROUTES.filter((r) => !SHEET.includes(r));
const GROUPS = [
  ['the main routes', PAGES, setUp],
  ['the sheet tabs', SHEET, setUpFilled],
] as const;

/**
 * One font for the width checks, so every machine measures the same text.
 * The app asks for the system UI font, which a Linux runner without one
 * resolves to whatever sans serif it has: CI's DejaVu Sans is wider than
 * the fallback on some local machines, and a route that fit by a few px
 * locally scrolled sideways on CI. DejaVu Sans is installed on both, and is
 * the wider of the two, so it is the stricter check.
 */
const MEASURED_FONT = [
  'html { font-family: "DejaVu Sans" !important; }',
  // The few monospace runs (`font-mono`, and code by default) likewise.
  '.font-mono, code, kbd, samp, pre { font-family: "DejaVu Sans Mono" !important; }',
].join(' ');

/**
 * A missing font is silently replaced by the next one, so without this the
 * checks would quietly go back to measuring each machine's own fallback.
 * Each forced font must draw a string at a width its generic fallback does
 * not.
 */
async function expectMeasuredFontInstalled(page: Page): Promise<void> {
  const widths = await page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    const width = (font: string) => {
      if (ctx === null) return 0;
      ctx.font = `40px ${font}`;
      return ctx.measureText('mmmmmmmmmmlllllliiiiWW').width;
    };
    return {
      sans: [width('"DejaVu Sans", monospace'), width('monospace')],
      mono: [width('"DejaVu Sans Mono", serif'), width('serif')],
    };
  });
  for (const [name, [forced, fallback]] of [
    ['DejaVu Sans', widths.sans],
    ['DejaVu Sans Mono', widths.mono],
  ] as const) {
    expect(
      forced,
      `${name} must be installed for the layout spec's width checks (fonts-dejavu-core on Debian and Ubuntu)`,
    ).not.toBe(fallback);
  }
}

/** Sets {@link MEASURED_FONT} on the page, once it is known to be there. */
async function applyMeasuredFont(page: Page, extra = ''): Promise<void> {
  await expectMeasuredFontInstalled(page);
  await page.addStyleTag({ content: `${extra} ${MEASURED_FONT}` });
}

test.describe('reflow at 320 CSS px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const [group, routes, open] of GROUPS) {
    test(`${group} do not scroll sideways, folds open`, async ({ page }) => {
      const id = await open(page);
      for (const route of routes) {
        await route.open(page, id);
        await applyMeasuredFont(page);
        await openFolds(page);
        await animationsSettled(page);
        await expectNoSidewaysScroll(page, route);
      }
    });
  }
});

test.describe('text at 200%', () => {
  for (const [group, routes, open] of GROUPS) {
    test(`${group} do not scroll sideways, folds open, and keep primary controls whole`, async ({
      page,
    }) => {
      const id = await open(page);
      for (const route of routes) {
        await route.open(page, id);
        // The browser's text-size setting, as a page sees it: a larger root
        // font, so everything sized in rem grows with it. In the one font
        // every machine measures with (see MEASURED_FONT).
        await applyMeasuredFont(page, 'html { font-size: 200% !important; }');
        await openFolds(page);
        await animationsSettled(page);
        await expectNoSidewaysScroll(page, route);
        for (const control of route.primary(page)) {
          await control.scrollIntoViewIfNeeded();
          await expect(control, `${route.name}: ${control}`).toBeInViewport({ ratio: 1 });
        }
        const viewport = page.viewportSize();
        if (viewport === null) throw new Error('No viewport');
        for (const text of route.keepsRoom?.(page) ?? []) {
          const { width } = await box(text);
          expect(width, `${route.name}: ${text} keeps room to be read`).toBeGreaterThanOrEqual(
            viewport.width / 4,
          );
        }
      }
    });
  }
});

/**
 * The sheets the routes open, on the smallest screen with text at 200% as
 * well: the reflow check runs at this size with plain text, and the text check
 * on a taller phone, so neither puts this much text in this little height. A
 * sheet is pinned to the bottom of the screen, so one that grows taller than
 * the screen runs off the top, where nothing scrolls to it. Its top must stay
 * on screen, and each primary control must scroll into view inside it.
 */
test.describe('sheets at 320 by 640 with text at 200%', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const [group, routes, open] of GROUPS) {
    const sheets = routes.filter((r) => r.panel !== undefined);
    if (sheets.length === 0) continue;
    test(`those ${group} open stay on screen and keep primary controls in reach`, async ({
      page,
    }) => {
      const id = await open(page);
      for (const route of sheets) {
        await route.open(page, id);
        await applyMeasuredFont(page, 'html { font-size: 200% !important; }');
        await animationsSettled(page);
        await expectNoSidewaysScroll(page, route);
        const panel = route.panel?.(page);
        if (panel === undefined) throw new Error(`${route.name} has no panel`);
        expect((await box(panel)).y, `${route.name}: the sheet's top`).toBeGreaterThanOrEqual(0);
        for (const control of route.primary(page)) {
          await control.scrollIntoViewIfNeeded();
          await expect(control, `${route.name}: ${control}`).toBeInViewport({ ratio: 1 });
        }
      }
    });
  }
});

/** A feat whose name runs long, to measure the room a Yours row leaves it. */
const LONG_FEAT = 'Gift of the Unending Lantern-Lit Harbour Night';

/** A collection goes by its book's title, so the title is the long name to fit. */
const LONG_BREW_TITLE = 'A Very Long Homebrew Book Shared by a Friend of the Table';

/** A collection with a long file name and title, as one shared from a friend might have. */
const LONG_BREW = jsonFile('a-very-long-homebrew-file-name-shared-by-a-friend.json', {
  _meta: { sources: [{ json: 'LONGBREW', full: LONG_BREW_TITLE }] },
  feat: [{ name: 'Lanternbearer of the Western Coast', source: 'LONGBREW', entries: ['Glow.'] }],
});

/**
 * The Workshop with something in each shelf: two feats of the player's (a
 * long name among them) and an imported file with a long name, so every row,
 * chip and card has words to fit.
 */
async function setUpWorkshop(page: Page): Promise<void> {
  await skipOfflineReadyNotice(page);
  await gotoRosterSettled(page);
  for (const name of ['Fire Gift', LONG_FEAT]) {
    await page.goto('/workshop/new/feat');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForURL(/\/workshop\/edit\/feat\//);
  }
  await page.goto('/workshop/new/spell');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Fire Spark');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL(/\/workshop\/edit\/spell\//);
  await importHomebrewFile(page, LONG_BREW);
  await answerImportPreview(page, `Import "${LONG_BREW.name}"?`);
}

/** The Workshop's states with content, each opened from the home. */
const WORKSHOP: readonly Route[] = [
  {
    name: 'workshop yours',
    open: async (page) => {
      await gotoHeading(page, '/workshop', 'Workshop');
      await expect(page.getByRole('link', { name: /^Gift of the Unending/ })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('link', { name: 'Make your own', exact: true }),
      ...WORKSHOP_SHELVES.map((name) => shelfButton(page, name)),
      page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Spells, 1' }),
      page.getByRole('link', { name: /^Gift of the Unending/ }),
    ],
    // The name itself, not its row: the row is always as wide as the list.
    keepsRoom: (page) => [
      page
        .getByRole('link', { name: /^Gift of the Unending/ })
        .getByText(LONG_FEAT, { exact: true }),
    ],
  },
  {
    name: 'workshop collections',
    open: async (page) => {
      await gotoHeading(page, '/workshop?shelf=collections', 'Workshop');
      await expect(page.getByRole('link', { name: /^A Very Long Homebrew/ })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('link', { name: 'Import a file or a link', exact: true }),
      page.getByRole('link', { name: /^The books\s*,/ }),
    ],
    // With text at 200% the long name's card is taller than the screen, so it
    // cannot be whole in view; what matters is that the name itself keeps room.
    keepsRoom: (page) => [
      page
        .getByRole('link', { name: /^A Very Long Homebrew/ })
        .getByText(LONG_BREW_TITLE, { exact: true }),
    ],
  },
  {
    name: 'workshop collection',
    open: async (page) => {
      await gotoHeading(page, '/workshop?shelf=collections', 'Workshop');
      await page.getByRole('link', { name: /^A Very Long Homebrew/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: LONG_BREW_TITLE })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('button', { name: 'Back', exact: true }),
      page.getByRole('switch', { name: `Use ${LONG_BREW_TITLE}`, exact: true }),
      page.getByRole('button', { name: 'Export a file', exact: true }),
      page.getByRole('button', { name: 'Delete this collection', exact: true }),
    ],
  },
  {
    name: 'workshop search',
    open: async (page) => {
      await gotoHeading(page, '/workshop', 'Workshop');
      await page.getByRole('searchbox', { name: /^Search your content/ }).fill('fire');
      await expect(page.getByRole('region', { name: 'In the books' })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('region', { name: 'Yours' }).getByRole('link', { name: /^Fire Gift/ }),
      page.getByRole('region', { name: 'In the books' }).getByRole('link', { name: /^Fireball/ }),
    ],
  },
  {
    // The longest of the Workshop's sheets: with text at 200% here it ran
    // hundreds of px off the top of the screen, its choices out of reach.
    name: 'workshop move',
    open: async (page) => {
      await gotoHeading(page, '/workshop', 'Workshop');
      await page.getByRole('button', { name: 'Select', exact: true }).click();
      await page.getByRole('checkbox', { name: /^Fire Gift\s*,/ }).check();
      await page.getByRole('button', { name: 'Move', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Move 1 entry', exact: true })).toBeVisible();
    },
    primary: (page) => {
      const sheet = page.getByRole('dialog', { name: 'Move 1 entry', exact: true });
      return [
        sheet.getByRole('radio').first(),
        sheet.getByRole('button', { name: 'Cancel', exact: true }),
        sheet.getByRole('button', { name: /^(Move here|Make and move)$/ }),
      ];
    },
    panel: (page) => page.getByRole('dialog', { name: 'Move 1 entry', exact: true }),
  },
];

test.describe('the Workshop with content, in every built-in theme', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  // One test per theme, so none runs near the timeout under load: each is a
  // setup and ten route states, where two themes in one came to 20. Body
  // text is measured in DejaVu Sans whatever the theme (MEASURED_FONT, the
  // strict case); what the reskins change here is their titles' font, their
  // corners and their edge widths (High contrast's are 2px).
  for (const theme of ['dark', 'light', 'parchment', 'modern', 'contrast']) {
    test(`in the ${theme} theme, does not scroll sideways at 320 px, and keeps its controls whole with text at 200%`, async ({
      page,
    }) => {
      await setUpWorkshop(page);
      for (const extra of ['', 'html { font-size: 200% !important; }']) {
        for (const route of WORKSHOP) {
          await route.open(page, '');
          await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
          await applyMeasuredFont(page, extra);
          // The theme's own title faces, not their fallbacks.
          await page.evaluate(() => document.fonts.ready);
          await animationsSettled(page);
          const at = { ...route, name: `${route.name} (${theme}${extra === '' ? '' : ', 200%'})` };
          await expectNoSidewaysScroll(page, at);
          for (const control of route.primary(page)) {
            await control.scrollIntoViewIfNeeded();
            await expect(control, `${at.name}: ${control}`).toBeInViewport({ ratio: 1 });
          }
          for (const text of route.keepsRoom?.(page) ?? []) {
            const { width } = await box(text);
            expect(width, `${at.name}: ${text} keeps room to be read`).toBeGreaterThanOrEqual(80);
          }
        }
      }
    });
  }
});

/**
 * The Workshop's editors, each filled in as far as a card, so a card's boxes
 * and toggles have to fit beside the editor's own fields.
 */
const EDITORS: readonly Route[] = [
  {
    name: 'workshop feat editor',
    open: async (page) => {
      await page.goto('/workshop/new/feat');
      await page.getByRole('textbox', { name: 'Name', exact: true }).fill(LONG_FEAT);
      await page.getByRole('button', { name: 'Speed', exact: true }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: LONG_FEAT, exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /^Remove .* to your Speed$/ })).toBeVisible();
      // Try it on works the change out after the card is drawn: its row is
      // part of what has to fit.
      await expect(page.getByText('was 30 ft.', { exact: true })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('button', { name: 'Back', exact: true }),
      page.getByRole('textbox', { name: 'Name', exact: true }),
      page.getByRole('button', { name: 'Add a benefit', exact: true }),
      page.getByRole('button', { name: /^Remove .* to your Speed$/ }),
      page.getByLabel('Speed: Amount', { exact: true }),
      page.getByRole('button', { name: 'Grows with level', exact: true }),
      page.getByRole('button', { name: 'Speed', exact: true }),
      page.getByRole('button', { name: 'Save', exact: true }),
    ],
    // The name, beside Back and the file view in the header.
    keepsRoom: (page) => [page.getByRole('heading', { level: 1, name: LONG_FEAT, exact: true })],
  },
  {
    name: 'workshop spell editor',
    open: async (page) => {
      await page.goto('/workshop/new/spell');
      await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Fire Spark');
      await page.getByRole('button', { name: 'Material', exact: true }).click();
      await page.getByRole('button', { name: 'Damage', exact: true }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Fire Spark', exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /^Remove .* damage$/ })).toBeVisible();
    },
    primary: (page) => [
      page.getByRole('combobox', { name: 'Level', exact: true }),
      page.getByRole('combobox', { name: 'School', exact: true }),
      page.getByRole('button', { name: 'Material', exact: true }),
      page.getByLabel('Cost in gold pieces', { exact: true }),
      page.getByRole('button', { name: /^Remove .* damage$/ }),
      page.getByRole('button', { name: 'More at higher levels', exact: true }),
      page.getByRole('heading', { level: 2, name: 'On the Spells tab', exact: true }),
      page.getByRole('button', { name: 'Save', exact: true }),
    ],
  },
];

/*
 * One test per editor, so neither runs near the timeout under load. One
 * theme, since the theme changes colours, not the layout.
 */
test.describe('the Workshop editors, with a card each', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const route of EDITORS) {
    test(`${route.name}: does not scroll sideways at 320 px, folds open, and keeps its controls whole with text at 200%`, async ({
      page,
    }) => {
      await skipOfflineReadyNotice(page);
      await gotoRosterSettled(page);
      for (const extra of ['', 'html { font-size: 200% !important; }']) {
        await route.open(page, '');
        await applyMeasuredFont(page, extra);
        await openFolds(page);
        await animationsSettled(page);
        const at = { ...route, name: `${route.name}${extra === '' ? '' : ' (200%)'}` };
        await expectNoSidewaysScroll(page, at);
        for (const control of route.primary(page)) {
          await control.scrollIntoViewIfNeeded();
          await expect(control, `${at.name}: ${control}`).toBeInViewport({ ratio: 1 });
        }
        for (const text of route.keepsRoom?.(page) ?? []) {
          const { width } = await box(text);
          expect(width, `${at.name}: ${text} keeps room to be read`).toBeGreaterThanOrEqual(80);
        }
      }
    });
  }
});

test.describe('the condition strip, every condition on', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('scrolls sideways inside itself, never the page, at 320 px and with text at 200%', async ({
    page,
  }) => {
    const id = await setUp(page);
    await addConditions(page, id, [...CONDITIONS], 2);
    const strip = page.getByRole('list', { name: 'Active effects' });
    const route = { name: 'the condition strip', open: async () => {}, primary: () => [] };

    for (const extra of ['', 'html { font-size: 200% !important; }']) {
      await gotoSheetTab(page, id, 'Stats');
      await applyMeasuredFont(page, extra);
      await animationsSettled(page);
      await expectNoSidewaysScroll(page, route);
      // Its row runs past the screen and scrolls, so this measured the case.
      const row = strip.locator('..');
      const { scrollWidth, clientWidth } = await row.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(scrollWidth).toBeGreaterThan(clientWidth);
      // One line, however many chips, so the header grows by no more than a
      // row: the first chip and the strip's end share it.
      const add = stripEnd(page);
      await add.scrollIntoViewIfNeeded();
      await expect(add).toBeInViewport({ ratio: 1 });
      const first = await box(strip.getByRole('listitem').first());
      const end = await box(add);
      expect(
        Math.abs(end.y + end.height / 2 - (first.y + first.height / 2)),
        'the chips share a line',
      ).toBeLessThan(1);
    }
  });
});

/** Where `locator` is drawn; fails if it is not. */
async function box(locator: Locator): Promise<DOMRectLike> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error(`${locator} is not drawn`);
  return b;
}

/** Two boxes overlap by more than a hairline. */
function overlaps(a: DOMRectLike, b: DOMRectLike): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1
  );
}
interface DOMRectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Whether focus is in `region`, and if so, the focused control when no part
 * of it can be seen: every point sampled across its box hits something else
 * (a fixed bar) or lies off the screen.
 */
function focusInSight(region: Locator): Promise<{ inside: boolean; hidden: string }> {
  return region.evaluate((root) => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || !root.contains(el)) return { inside: false, hidden: '' };
    const b = el.getBoundingClientRect();
    for (const fx of [0.1, 0.5, 0.9]) {
      for (const fy of [0.1, 0.5, 0.9]) {
        const hit = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
        if (hit !== null && el.contains(hit)) return { inside: true, hidden: '' };
      }
    }
    const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? '';
    return { inside: true, hidden: `${el.tagName.toLowerCase()} "${name}"` };
  });
}

/**
 * Tabs forward through every control in `region`, then back with Shift+Tab,
 * and returns each one that had focus while no part of it could be seen
 * (`focusInSight`). Fails if the walk took fewer than `minSteps` presses in
 * all.
 */
async function hiddenWhileFocused(page: Page, region: Locator, minSteps = 1): Promise<string[]> {
  const controls = region.locator(
    'a[href], button:not([disabled]), input:not([disabled]), select, textarea',
  );
  // A blank character's Spells tab has nothing to focus.
  if ((await controls.count()) === 0) return [];
  await controls.first().focus();
  const hidden: string[] = [];
  const check = () => focusInSight(region);
  let steps = 0;
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 400; i++) {
      const at = await check();
      if (!at.inside) break;
      if (at.hidden !== '') hidden.push(`${key}: ${at.hidden}`);
      await page.keyboard.press(key);
      steps++;
    }
    if (key === 'Tab') await page.keyboard.press('Shift+Tab');
  }
  expect(steps, 'the walk moved through the region').toBeGreaterThanOrEqual(minSteps);
  return hidden;
}

/**
 * The elements of a fixed panel that stick out past its right edge. A fixed
 * panel never widens the page, so `expectNoSidewaysScroll` cannot see them.
 */
function pastRightEdge(panel: Locator): Promise<string[]> {
  return panel.evaluate((el) => {
    const edge = el.getBoundingClientRect().right;
    return [...el.querySelectorAll('*')]
      .filter((child) => child.getBoundingClientRect().right > edge + 0.5)
      .slice(0, 5)
      .map((child) => `${child.tagName.toLowerCase()} "${child.textContent?.trim().slice(0, 30)}"`);
  });
}

/**
 * Whether a control's words run past its padding box, the pill inside its
 * transparent tap border, as a rectangle: a pill's round ends are not traced.
 * A word wider than its button is a text node, which `pastRightEdge` cannot
 * see. Text alone: a lift mark sits past it by design.
 */
function textOutsidePill(control: Locator): Promise<boolean> {
  return control.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const left = box.left + el.clientLeft;
    const top = box.top + el.clientTop;
    const [right, bottom] = [left + el.clientWidth, top + el.clientHeight];
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
      range.selectNodeContents(node);
      const past = [...range.getClientRects()].some(
        (r) =>
          r.width > 0 &&
          (r.left < left - 0.5 ||
            r.right > right + 0.5 ||
            r.top < top - 0.5 ||
            r.bottom > bottom + 0.5),
      );
      if (past) return true;
    }
    return false;
  });
}

test.describe('the dice tray and the roll toast', () => {
  for (const [when, viewport, extra] of [
    ['at 320 CSS px', { width: 320, height: 640 }, ''],
    ['with text at 200%', undefined, 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`keep both views and the toast whole ${when}`, async ({ page }) => {
      if (viewport !== undefined) await page.setViewportSize(viewport);
      const id = await setUp(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await page.getByRole('button', { name: 'Dice tray' }).click();
      const dice = page.getByRole('dialog', { name: 'Dice' });
      await expect(dice).toBeVisible();
      await animationsSettled(page);

      await dice.getByRole('button', { name: 'd20', exact: true }).click();
      await dice.getByRole('button', { name: 'd8', exact: true }).click();
      expect(await pastRightEdge(dice), 'Roll: past the sheet').toEqual([]);
      for (const control of [
        dice.getByRole('button', { name: 'History' }),
        dice.getByRole('button', { name: 'Adv (advantage)', exact: true }),
        dice.getByRole('button', { name: 'd100', exact: true }),
        dice.getByRole('button', { name: 'Custom dice' }),
        dice.getByRole('textbox', { name: 'Dice expression' }),
        dice.getByRole('button', { name: 'Roll', exact: true }).last(),
      ]) {
        await control.scrollIntoViewIfNeeded();
        await expect(control, `Roll: ${control}`).toBeInViewport({ ratio: 1 });
      }

      await dice.getByRole('button', { name: 'History' }).click();
      expect(await pastRightEdge(dice), 'History: past the sheet').toEqual([]);
      for (const control of [
        dice.getByRole('button', { name: 'Clear all' }),
        dice.getByRole('button', { name: /^Remove d8 roll/ }),
      ]) {
        await control.scrollIntoViewIfNeeded();
        await expect(control, `History: ${control}`).toBeInViewport({ ratio: 1 });
      }

      // A roll, closed straight after, so its toast is up to measure.
      await dice.getByRole('button', { name: 'Roll', exact: true }).first().click();
      await dice.getByRole('button', { name: 'd6', exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(dice).toBeHidden();
      const toast = page.getByRole('button', { name: /^d6: \d+\. .*Open roll history$/ });
      await expect(toast).toBeInViewport({ ratio: 1 });
      expect(await pastRightEdge(toast), 'the toast: past its edge').toEqual([]);
    });
  }
});

/** A box's edges, as `getBoundingClientRect` gives them. */
interface Edges {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * The lines a run of words takes, each as the box its text fills, read with a
 * `Range` over its text: the words themselves, not their element, which a
 * squeezed row can leave narrower than they are.
 */
function textLines(words: Locator): Promise<Edges[]> {
  return words.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()]
      .filter((r) => r.width > 0)
      .map(({ left, right, top, bottom }) => ({ left, right, top, bottom }));
  });
}

/**
 * The words of a run that break across lines, each read with a `Range` over
 * its own letters: a word whose letters sit on two lines was split.
 */
function brokenWords(words: Locator): Promise<string[]> {
  return words.evaluate((el) => {
    const broken: string[] = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      for (const word of (node.textContent ?? '').matchAll(/\S+/g)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const lines = new Set(
          [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
        );
        if (lines.size > 1) broken.push(word[0]);
      }
    }
    return broken;
  });
}

const edges = (b: { x: number; y: number; width: number; height: number }): Edges => ({
  left: b.x,
  right: b.x + b.width,
  top: b.y,
  bottom: b.y + b.height,
});
const within = (inner: Edges, outer: Edges) =>
  inner.left >= outer.left - 0.5 &&
  inner.right <= outer.right + 0.5 &&
  inner.top >= outer.top - 0.5 &&
  inner.bottom <= outer.bottom + 0.5;
const overlap = (a: Edges, b: Edges) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

/**
 * The roll prompt's and the damage prompt's top row: a copy of the chip that
 * rolled, the words for what rolls, and Cancel. On a phone with text at 150%
 * or 200%, the three side by side left the words no width (a letter a line,
 * the prompt's top far above the screen) and pushed Cancel past the prompt's
 * edge. Opened from the long spell's chips on Play: its attack chip, whose
 * copy wears what Play's chips wear, and its damage chip, whose copy is plain.
 */
test.describe('the roll prompt', () => {
  for (const [when, width, extra] of [
    ['at 320 CSS px', 320, ''],
    ['at 320 CSS px with text at 150%', 320, 'html { font-size: 150% !important; }'],
    ['at 320 CSS px with text at 200%', 320, 'html { font-size: 200% !important; }'],
    ['at 375 CSS px with text at 200%', 375, 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`keeps its chip, words and Cancel inside it, and on screen, ${when}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      const id = await setUpFilled(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      const row = page.locator('[data-spell-row]').filter({ hasText: 'Lance of Searing Radiance' });
      for (const opener of [
        row.getByRole('button', { name: /Atk \+\d+$/ }),
        row.getByRole('button', { name: /^\d+d\d+$/ }).first(),
      ]) {
        const face = (await opener.innerText()).trim();
        await opener.click();
        const prompt = page.getByRole('group', { name: /, choose and \w+$/ });
        await expect(prompt).toBeVisible();
        await animationsSettled(page);
        const what = ((await prompt.getAttribute('aria-label')) ?? '').replace(
          /, choose and \w+$/,
          '',
        );

        // Its top on the screen: one taller than the screen scrolls inside,
        // so its top row comes back into view, where one run up past the
        // screen's top never could.
        const frame = edges(await box(prompt));
        expect(frame.top, `${what}: its top above the screen`).toBeGreaterThanOrEqual(-0.5);
        const cancel = prompt.getByRole('button', { name: /^Cancel this/ });
        await cancel.scrollIntoViewIfNeeded();
        await expect(cancel, `${what}: Cancel off the screen`).toBeInViewport({ ratio: 1 });
        expect(await pastRightEdge(prompt), `${what}: past the prompt`).toEqual([]);

        const button = edges(await box(cancel));
        // The header chip is a picture (aria-hidden), so it is found by its words.
        const chip = await textLines(prompt.getByText(face, { exact: true }).first());
        const label = prompt.getByText(what, { exact: true });
        const words = await textLines(label);
        expect(within(button, frame), `${what}: Cancel past the prompt`).toBe(true);
        for (const [name, lines] of [
          ['the chip’s words', chip],
          ['the label', words],
        ] as const) {
          expect(lines.length, `${what}: ${name} not drawn`).toBeGreaterThan(0);
          for (const line of lines) {
            expect(within(line, frame), `${what}: ${name} past the prompt`).toBe(true);
            expect(overlap(line, button), `${what}: ${name} under Cancel`).toBe(false);
          }
        }
        for (const a of chip) {
          for (const b of words)
            expect(overlap(a, b), `${what}: the chip over the label`).toBe(false);
        }
        // A label squeezed narrower than its words breaks them, a letter a
        // line once it has no width at all.
        expect(await brokenWords(label), `${what}: words broken across lines`).toEqual([]);

        await page.keyboard.press('Escape');
        await expect(prompt).toBeHidden();
      }
    });
  }
});

test.describe('the Effects picker', () => {
  for (const [when, viewport, extra] of [
    ['at 320 CSS px', { width: 320, height: 640 }, ''],
    ['at 375 CSS px', { width: 375, height: 812 }, ''],
    ['with text at 200%', undefined, 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`scrolls only up and down, its chips focused at the edge ${when}`, async ({ page }) => {
      if (viewport !== undefined) await page.setViewportSize(viewport);
      const id = await setUp(page);
      // Conditions on first, so On you now leads the picker: the longest
      // names, a debuff's edge and an x apiece.
      await addConditions(page, id, ['Incapacitated', 'Frightened', 'Restrained'], 2);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await stripEnd(page).click();
      const picker = page.getByRole('dialog', { name: 'Effects' });
      await expect(picker).toBeVisible();
      await animationsSettled(page);
      await expect(picker.getByRole('list', { name: 'On you now' })).toBeVisible();

      // The part that scrolls, which holds the search on every view.
      const scroll = picker.getByRole('searchbox', { name: 'Search effects' }).locator('../..');
      const width = () =>
        scroll.evaluate((el) => ({
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          scrollLeft: el.scrollLeft,
        }));
      /** Every control focused in turn: none may scroll the picker sideways. */
      const focusEach = async () => {
        for (const chip of await scroll.getByRole('button').all()) {
          await chip.focus();
          expect((await width()).scrollLeft, `focusing ${chip}`).toBe(0);
        }
      };
      const before = await width();
      expect(before.scrollWidth, 'the picker scrolls sideways').toBe(before.clientWidth);
      expect(await pastRightEdge(scroll), 'past the picker').toEqual([]);

      // Every chip focused in turn, as a keyboard or a tap would: none may
      // scroll the picker sideways to bring its clear border in.
      await focusEach();

      // Each row's first chip still lines its face up with the headings:
      // only its clear border sits outside the column.
      const heading = await box(picker.getByRole('heading', { name: 'Helping you' }));
      // Helping you and Conditions.
      const rows = scroll.locator('h3 + div');
      await expect(rows).toHaveCount(2);
      for (const row of await rows.all()) {
        const face = await row
          .getByRole('button')
          .first()
          .evaluate(
            (el) =>
              el.getBoundingClientRect().x +
              Number.parseFloat(getComputedStyle(el).borderLeftWidth),
          );
        expect(Math.abs(face - heading.x), 'a chip face off the headings').toBeLessThan(0.5);
      }
      // So does On you now's first pill, which has no clear border.
      const pill = await box(
        picker.getByRole('list', { name: 'On you now' }).getByRole('listitem').first(),
      );
      expect(Math.abs(pill.x - heading.x), 'a pill off the headings').toBeLessThan(0.5);

      // The Browse page, whose rows show the whole of what each does.
      await picker.getByRole('button', { name: /^Browse all \d+$/ }).click();
      await expect(picker.getByText(/^\d+ here\. Search finds the rest\.$/)).toBeVisible();
      const browsing = await width();
      expect(browsing.scrollWidth, 'the Browse page scrolls sideways').toBe(browsing.clientWidth);
      expect(await pastRightEdge(scroll), 'past the Browse page').toEqual([]);
      await focusEach();
    });
  }
});

test.describe('the HP sheet', () => {
  for (const [when, viewport, extra] of [
    ['at 320 CSS px', { width: 320, height: 640 }, ''],
    ['with text at 200%', undefined, 'html { font-size: 200% !important; }'],
    [
      'at 320 CSS px with text at 200%',
      { width: 320, height: 640 },
      'html { font-size: 200% !important; }',
    ],
    ['on a phone on its side', { width: 851, height: 393 }, ''],
  ] as const) {
    test(`keeps every mode and key whole ${when}`, async ({ page }) => {
      if (viewport !== undefined) await page.setViewportSize(viewport);
      // A played character holding temp HP: the longest line under the keypad
      // and the longest context beside the title.
      const id = await setUpFilled(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await page.getByRole('button', { name: 'Temp HP' }).click();
      const sheet = page.getByRole('dialog', { name: 'Hit points' });
      await expect(sheet).toBeVisible();
      const quick = sheet.getByRole('group', { name: 'Add to the amount' });
      const keypad = sheet.getByRole('group', { name: 'Keypad' });
      await animationsSettled(page);
      await keypad.getByRole('button', { name: '5' }).click();
      await sheet.getByRole('button', { name: 'Set temp HP to 5' }).click();
      await expect(sheet).toBeHidden();

      // The card's two buttons, whole, however their row wrapped.
      const route = { name: 'the HP card', open: async () => {}, primary: () => [] };
      await animationsSettled(page);
      await expectNoSidewaysScroll(page, route);
      for (const name of ['Damage', 'Heal']) {
        const action = page.getByRole('button', { name, exact: true });
        await action.scrollIntoViewIfNeeded();
        await expect(action, name).toBeInViewport({ ratio: 1 });
        expect(await pastRightEdge(action), `${name}: past its edge`).toEqual([]);
      }

      await page.getByRole('button', { name: 'Damage', exact: true }).click();
      await expect(sheet).toBeVisible();
      await animationsSettled(page);
      for (const [mode, confirm] of [
        ['Damage', 'Take 150 damage'],
        ['Heal', /^Heal \d+ HP$|^Already at full HP$/],
        ['Temp HP', 'Set temp HP to 150'],
      ] as const) {
        await sheet.getByRole('button', { name: mode, exact: true }).click();
        // 14, +1 is 15, and a 0 typed on its end is 150.
        if (mode === 'Damage') {
          for (const digit of ['1', '4'])
            await keypad.getByRole('button', { name: digit, exact: true }).click();
          await quick.getByRole('button', { name: '+1', exact: true }).click();
          await keypad.getByRole('button', { name: '0', exact: true }).click();
        }
        expect(await pastRightEdge(sheet), `${mode}: past the sheet`).toEqual([]);
        for (const control of [
          sheet.getByRole('button', { name: mode, exact: true }),
          quick.getByRole('button', { name: '+15', exact: true }),
          keypad.getByRole('button', { name: '1', exact: true }),
          keypad.getByRole('button', { name: 'Clear' }),
          keypad.getByRole('button', { name: 'Undo' }),
          sheet.getByRole('button', { name: confirm }),
        ]) {
          await control.scrollIntoViewIfNeeded();
          await expect(control, `${mode}: ${control}`).toBeInViewport({ ratio: 1 });
          expect(await pastRightEdge(control), `${mode}: ${control} past its edge`).toEqual([]);
        }
        // The confirm never scrolls away with the keys.
        await keypad.getByRole('button', { name: '1', exact: true }).scrollIntoViewIfNeeded();
        await expect(sheet.getByRole('button', { name: confirm })).toBeInViewport({ ratio: 1 });
      }
    });
  }
});

test.describe("the HP card's defenses chip", () => {
  for (const [when, viewport, extra] of [
    ['at 320 CSS px', { width: 320, height: 640 }, ''],
    ['with text at 200%', undefined, 'html { font-size: 200% !important; }'],
    [
      'at 320 CSS px with text at 200%',
      { width: 320, height: 640 },
      'html { font-size: 200% !important; }',
    ],
  ] as const) {
    test(`names one resistance and keeps the card's top row whole ${when}`, async ({ page }) => {
      if (viewport !== undefined) await page.setViewportSize(viewport);
      // Bludgeoning, the longest of the 13 types, beside temp HP held.
      const id = await setUpWarded(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await page.getByRole('button', { name: 'Temp HP' }).click();
      const sheet = page.getByRole('dialog', { name: 'Hit points' });
      await animationsSettled(page);
      await sheet.getByRole('group', { name: 'Keypad' }).getByRole('button', { name: '5' }).click();
      await sheet.getByRole('button', { name: 'Set temp HP to 5' }).click();
      await expect(sheet).toBeHidden();

      const route = { name: 'the HP card', open: async () => {}, primary: () => [] };
      await animationsSettled(page);
      await expectNoSidewaysScroll(page, route);
      const chip = page.getByRole('button', { name: 'Resists bludgeoning damage' });
      await expect(chip).toHaveText('Resists bludgeoning');
      const label = page.getByText('Hit points', { exact: true });
      const temp = page.getByRole('button', { name: '+5 temp hit points' });
      for (const control of [chip, temp]) {
        await expect(control, `${control}`).toBeInViewport({ ratio: 1 });
        expect(await pastRightEdge(control), `${control}: past its edge`).toEqual([]);
        expect(await textOutsidePill(control), `${control}: words past its pill`).toBe(false);
      }
      // Nothing in the row lies over another: each takes its own taps.
      for (const [one, other] of [
        [chip, label],
        [temp, label],
        [chip, temp],
      ] as const) {
        const [a, b] = [await box(one), await box(other)];
        const overlaps =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlaps, `${one} over ${other}`).toBe(false);
      }
    });
  }
});

/**
 * The filled caster at 174 of 264 HP (three digits each, the widest the HP
 * button shows) with 15 temp HP held, and the fixture's level of exhaustion
 * on the condition strip.
 */
async function setUpHpButton(page: Page): Promise<string> {
  const blank = await getCharacter(page, await setUp(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'layout-hp-button';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
  const json = JSON.parse(file.buffer.toString('utf8'));
  json.character.overrides = { ...json.character.overrides, maxHp: { value: 264 } };
  Object.assign(json.character.play, { currentHp: 174, tempHp: 15, hpInitialized: true });
  await gotoRoster(page);
  await importCharacterFile(page, jsonFile(file.name, json));
  await answerImportPreview(page, previewTitle);
  return id;
}

/**
 * The HP button (Play tab round 2, PR 20), shown once the page is scrolled
 * past the HP card: it must never widen the page, push the strip's end off
 * screen or change the header's height (the first column and the button's
 * own watch read it). Where the row is short in rem it gives way, the max,
 * temp HP and then the button itself; from 40rem of the page's own text size
 * it sits in the header instead.
 */
test.describe('the HP button, scrolled past the HP card', () => {
  const hpButton = (page: Page) => page.getByRole('button', { name: /^HP \d+ of \d+/ });
  const headerHeight = (page: Page) =>
    page.getByRole('banner').evaluate((el) => el.getBoundingClientRect().height);

  for (const [when, viewport, extra, shows, where] of [
    ['at 320 CSS px', { width: 320, height: 640 }, '', '174/ 264+15', 'strip'],
    ['on a phone', { width: 412, height: 839 }, '', '174/ 264+15', 'strip'],
    ['on a phone with text at 200%', { width: 412, height: 839 }, '200%', '174', 'strip'],
    ['at 390 CSS px with text at 200%', { width: 390, height: 664 }, '200%', null, 'strip'],
    [
      'at 640 CSS px with text at 200%',
      { width: 640, height: 800 },
      '200%',
      '174/ 264+15',
      'strip',
    ],
    ['at 800 CSS px', { width: 800, height: 600 }, '', '174/ 264+15', 'header'],
    [
      'at 1280 CSS px with text at 200%',
      { width: 1280, height: 800 },
      '200%',
      '174/ 264+15',
      'header',
    ],
  ] as const) {
    test(`keeps the page, the strip's end and the header's height ${when}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const id = await setUpHpButton(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra === '' ? '' : `html { font-size: ${extra} !important; }`);
      await animationsSettled(page);
      const before = await headerHeight(page);
      await expect(hpButton(page)).toBeHidden();

      const longRest = page.getByRole('button', { name: 'Long rest', exact: true });
      await longRest.scrollIntoViewIfNeeded();
      await animationsSettled(page);
      const route = { name: `the HP button ${when}`, open: async () => {}, primary: () => [] };
      await expectNoSidewaysScroll(page, route);
      expect(await headerHeight(page), 'the header kept its height').toBe(before);
      await expect(stripEnd(page)).toBeInViewport({ ratio: 1 });
      const button = hpButton(page);
      if (shows === null) {
        // No room beside the strip's end: it gives way entirely.
        const there = page.getByRole('button', { name: /^HP \d+ of \d+/, includeHidden: true });
        await expect(there).toHaveCount(1);
        await expect(there).toBeHidden();
        return;
      }
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect(button).toHaveAccessibleName('HP 174 of 264, plus 15 temporary, change');
      // What gives way is out of the layout, so innerText says what is drawn.
      expect((await button.innerText()).replace(/\s+/g, '')).toBe(shows.replace(/\s+/g, ''));
      const pill = button.locator('span').first();
      expect(await textOutsidePill(pill), 'words past its pill').toBe(false);
      const header = page.getByRole('banner');
      const strip = page.getByRole('list', { name: 'Active effects' });
      if (where === 'header') {
        // Before Dice, among the header's own buttons.
        const dice = header.getByRole('button', { name: 'Dice tray' });
        expect(
          await button.evaluate((el, d) => el.nextElementSibling === d, await dice.elementHandle()),
        ).toBe(true);
      } else {
        // At the strip's start, beside the list rather than in it, and the
        // end still says how many chips are out of sight.
        expect(await strip.evaluate((el, b) => el.contains(b), await button.elementHandle())).toBe(
          false,
        );
        const [b, end] = [await box(button), await box(stripEnd(page))];
        expect(b.x + b.width, 'the button ends before the strip does').toBeLessThanOrEqual(end.x);
        expect(Math.abs(b.y + b.height / 2 - (end.y + end.height / 2)), 'one row').toBeLessThan(1);
      }
    });
  }

  // The card counts as out of view once it is all under the sticky header,
  // not only once it has left the window. No measured font: the header's own
  // height is what is read.
  test("counts the card out of view under the header's foot, and back in just below it", async ({
    page,
  }) => {
    const id = await setUpHpButton(page);
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    const card = page
      .getByRole('button', { name: /hit points$/ })
      .filter({ hasText: '/' })
      .locator('xpath=ancestor::section[1]');
    const headerFoot = () =>
      page.getByRole('banner').evaluate((el) => el.getBoundingClientRect().bottom);
    // Scrolls so the card's bottom sits `by` px below the header's foot.
    const cardBottomAt = async (by: number) => {
      const [bottom, foot] = [
        await card.evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY),
        await headerFoot(),
      ];
      const y = Math.round(bottom - foot - by);
      await page.evaluate((to) => window.scrollTo(0, to), y);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
    };
    await cardBottomAt(-8);
    const cardBox = await box(card);
    expect(cardBox.y + cardBox.height, 'the card ends inside the window').toBeGreaterThan(0);
    expect(cardBox.y + cardBox.height, 'the card ends under the header').toBeLessThan(
      await headerFoot(),
    );
    await expect(hpButton(page)).toBeVisible();
    await cardBottomAt(8);
    await expect(hpButton(page)).toBeHidden();
  });
});

/**
 * The caster as a Warlock 17 and Sorcerer 5: pact slots and four arcana in
 * full rows, the shared-slots caption, a 1st level of four pips (a full row),
 * then a 2nd of three and a 3rd of two (cells). The pact class is the
 * fixture's homebrew with a Warlock beside its two, so its slots are the
 * warlock's table.
 */
async function setUpPactCaster(page: Page): Promise<string> {
  const blank = await getCharacter(page, await setUp(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'layout-pact';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
  const json = JSON.parse(file.buffer.toString('utf8'));
  json.homebrew[0].json.class.push({
    name: 'Warlock',
    source: 'E2EC',
    hd: { number: 1, faces: 8 },
    proficiency: ['wis', 'cha'],
    casterProgression: 'pact',
    spellcastingAbility: 'cha',
    classFeatures: [],
  });
  json.character.classes = [
    { ref: { name: 'Warlock', source: 'E2EC' }, levels: 17, hp: Array(17).fill('avg') },
    { ref: { name: 'Sorcerer', source: 'E2EC' }, levels: 5, hp: Array(5).fill('avg') },
  ];
  await gotoRoster(page);
  await importCharacterFile(page, jsonFile(file.name, json));
  await answerImportPreview(page, previewTitle);
  return id;
}

/** The names of the slot grid's pips: leveled slots, pact slots and arcana. */
const SLOT_PIP = /^(Level \d slot \d|Pact slot \d|Level \d arcanum)$/;

/**
 * The pips, or their focus rings, that a clipping ancestor hides any part of,
 * on any side: the slot grid's frame clips what runs past it, which never
 * scrolls the page, so a pip cut in half there passes every check of the
 * page's width. Each pip is focused from the keyboard's side (a Tab first),
 * so its ring is the one a keyboard user sees.
 */
async function clippedPips(page: Page): Promise<string[]> {
  await page.keyboard.press('Tab');
  return page.evaluate((source) => {
    const pattern = new RegExp(source);
    const out: string[] = [];
    const pips = [...document.querySelectorAll<HTMLElement>('button[aria-label]')].filter((b) =>
      pattern.test(b.getAttribute('aria-label') ?? ''),
    );
    for (const pip of pips) {
      pip.focus();
      const style = getComputedStyle(pip);
      const ring = pip.matches(':focus-visible')
        ? Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset)
        : Number.NaN;
      const r = pip.getBoundingClientRect();
      const name = pip.getAttribute('aria-label') ?? '';
      if (Number.isNaN(ring)) {
        out.push(`${name}: no focus ring`);
        continue;
      }
      const reach = Math.max(ring, 0);
      for (let el = pip.parentElement; el !== null; el = el.parentElement) {
        const clip = getComputedStyle(el);
        if (clip.overflowX === 'visible' && clip.overflowY === 'visible') continue;
        const c = el.getBoundingClientRect();
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5) out.push(name);
        else if (
          r.left - reach < c.left - 0.5 ||
          r.right + reach > c.right + 0.5 ||
          r.top - reach < c.top - 0.5 ||
          r.bottom + reach > c.bottom + 0.5
        ) {
          out.push(`${name}: focus ring`);
        } else continue;
        break;
      }
    }
    pips.at(-1)?.blur();
    return pips.length === 0 ? ['no pips found'] : out;
  }, SLOT_PIP.source);
}

/**
 * The pips of a narrow cell (not a full row) that dropped below its name: a
 * track holds three beside the level's name and count, and they leave it only
 * when text is enlarged.
 */
function pipsBelowName(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const pip of document.querySelectorAll('button[aria-label]')) {
      const name = pip.getAttribute('aria-label') ?? '';
      if (!/^Level \d slot \d$/.test(name)) continue;
      const cell = pip.parentElement?.parentElement;
      const label = cell?.firstElementChild;
      if (cell === null || cell === undefined || label === null || label === undefined) continue;
      if (cell.className.includes('col-span-full')) continue;
      if (pip.getBoundingClientRect().top >= label.getBoundingClientRect().bottom) out.push(name);
    }
    return out;
  });
}

/**
 * Play's slot grid (Pips README): levels side by side as the card allows, a
 * level of more pips than a cell holds on a full row, pact slots and arcana
 * above. At 200% text a track of 9.5rem is wider than a phone's card, and a
 * name with one arcanum is wider than its cell, so each is held to the card.
 * At 370 px the card holds two tracks of about 153px, the least a cell of
 * three pips is drawn in at this text size; that case is measured in the
 * app's own font (bundled, so the same on every machine), since whether three
 * pips fit beside a level's count is a question of that font's widths.
 */
test.describe("Play's spell slot grid", () => {
  for (const [when, viewport, extra] of [
    ['at 320 CSS px', { width: 320, height: 640 }, ''],
    ['at 370 CSS px in the app font', { width: 370, height: 740 }, undefined],
    ['with text at 200%', undefined, 'html { font-size: 200% !important; }'],
    [
      'at 320 CSS px with text at 200%',
      { width: 320, height: 640 },
      'html { font-size: 200% !important; }',
    ],
  ] as const) {
    test(`keeps every pip and its focus ring inside the card ${when}`, async ({ page }) => {
      if (viewport !== undefined) await page.setViewportSize(viewport);
      const id = await setUpPactCaster(page);
      await gotoSheetTab(page, id, 'Play');
      if (extra === undefined) {
        // The level's count is drawn in Atkinson Hyperlegible Next itself, not
        // a fallback: `fonts.check` alone says yes for a family with no faces.
        const atkinson = await page.evaluate(async () => {
          await document.fonts.ready;
          const name = 'Atkinson Hyperlegible Next';
          const count = [...document.querySelectorAll('span')].find((s) =>
            /^\d+ of \d+$/.test(s.textContent ?? ''),
          );
          return {
            first: count === undefined ? '' : getComputedStyle(count).fontFamily.split(',')[0],
            loaded: [...document.fonts].some(
              (f) => f.family.replace(/"/g, '') === name && f.status === 'loaded',
            ),
          };
        });
        expect(atkinson).toEqual({ first: '"Atkinson Hyperlegible Next"', loaded: true });
      } else await applyMeasuredFont(page, extra);
      await expect(page.getByRole('button', { name: 'Level 6 arcanum' })).toBeVisible();
      await animationsSettled(page);
      await expectNoSidewaysScroll(page, {
        name: "Play's slots",
        open: async () => {},
        primary: () => [],
      });
      // Pact 4, arcana 4, then 4, 3 and 2 leveled slots.
      await expect(page.getByRole('button', { name: SLOT_PIP })).toHaveCount(17);
      expect(await clippedPips(page)).toEqual([]);
      if (extra === undefined) expect(await pipsBelowName(page)).toEqual([]);
    });
  }
});

/**
 * A caster past six spells, so Play's spell card has its search and filters:
 * the filled caster's lance and six more, over four casting times and four
 * levels. Returns its id.
 */
async function setUpSpellFilters(page: Page): Promise<string> {
  const blank = await getCharacter(page, await setUp(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'layout-spell-filters';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
  const json = JSON.parse(file.buffer.toString('utf8'));
  for (const [name, level, unit] of [
    ['Ember Flick', 0, 'action'],
    ['Thornguard', 1, 'reaction'],
    ['Bright Oath', 1, 'bonus'],
    ['Hold the Line', 2, 'bonus'],
    ['Stoneward', 2, 'minute'],
    ['Skyward Stride', 3, 'action'],
  ] as const) {
    json.homebrew[0].json.spell.push({
      name,
      source: 'E2EC',
      level,
      school: 'A',
      time: [{ number: 1, unit }],
      duration: [{ type: 'instant' }],
      entries: [`${name} does what it says.`],
    });
    json.character.spellcasting['sorcerer|e2ec'].known.push({ name, source: 'E2EC' });
  }
  await gotoRoster(page);
  await importCharacterFile(page, jsonFile(file.name, json));
  await answerImportPreview(page, previewTitle);
  return id;
}

/**
 * Play's spell filter bar (DS-001 FilterChips), with a level chip on so Row 1
 * holds all three: the search, Filters with its count, and Clear. The two
 * buttons wrap below the field as a pair rather than squeeze it, and each
 * keeps its words inside its pill, at a phone's narrowest and with text at
 * 200%.
 */
test.describe("Play's spell filter bar", () => {
  for (const [when, viewport, extra] of [
    ['at 320 CSS px', { width: 320, height: 640 }, ''],
    ['with text at 200%', undefined, 'html { font-size: 200% !important; }'],
    [
      'at 320 CSS px with text at 200%',
      { width: 320, height: 640 },
      'html { font-size: 200% !important; }',
    ],
  ] as const) {
    test(`keeps the search, Filters and Clear whole ${when}`, async ({ page }) => {
      if (viewport !== undefined) await page.setViewportSize(viewport);
      const id = await setUpSpellFilters(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      const search = page.getByRole('searchbox', { name: 'Search spells' });
      await expect(search).toBeVisible();
      const filters = page.getByRole('button', { name: /^Filters/ });
      await filters.click();
      await page
        .getByRole('group', { name: 'Spells by level', exact: true })
        .getByRole('button', { name: 'Level 1', exact: true })
        .click();
      const clear = page.getByRole('button', { name: 'Clear', exact: true });
      await expect(clear).toBeVisible();
      await expect(filters).toHaveAccessibleName(/^Filters\s*1\s*on$/);
      await animationsSettled(page);
      await expectNoSidewaysScroll(page, {
        name: "Play's spell filters",
        open: async () => {},
        primary: () => [],
      });
      // The card clips nothing here, so a control cut short would not widen
      // the page: each is measured against the card, and its words its pill.
      const card = search.locator('xpath=ancestor::section[1]');
      expect(await pastRightEdge(card), 'past the card').toEqual([]);
      for (const control of [search, filters, clear]) {
        await control.scrollIntoViewIfNeeded();
        await expect(control).toBeInViewport({ ratio: 1 });
        expect(await pastRightEdge(control), `${control}: past its edge`).toEqual([]);
      }
      for (const control of [filters, clear]) {
        expect(await textOutsidePill(control), `${control}: words past its pill`).toBe(false);
      }
    });
  }
});

/**
 * The words of each Play card's heading row drawn over one another: the
 * card's name, its folded summary, Spellcasting's badges and, in reorder mode
 * (plan PR 17), the card's Move up and Move down. A word too long for its room
 * runs past its element's box rather than wrapping, so the words' own boxes
 * are measured, not their elements'. The move buttons must also stay inside
 * the heading's row.
 */
function headingOverlaps(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const words = (el: Element | undefined) => {
      if (el === undefined) return [];
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].filter((r) => r.width > 0);
    };
    const meet = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    const out: string[] = [];
    for (const button of document.querySelectorAll('h2 > button[aria-expanded]')) {
      const [title, summary] = button.querySelectorAll(':scope > span');
      const name = title?.textContent ?? '';
      const row = button.parentElement?.parentElement;
      const boxes = (el: Element | null | undefined) =>
        [...(el?.querySelectorAll('*') ?? [])]
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.width > 0);
      const moves = row?.querySelector(':scope > [data-play-move]');
      const aside = button.parentElement?.nextElementSibling;
      const parts = [
        ['name', words(title)],
        ['summary', words(summary)],
        ['badges', aside === moves ? [] : boxes(aside)],
        ['moves', boxes(moves)],
      ] as const;
      parts.forEach(([a, as], i) => {
        for (const [b, bs] of parts.slice(i + 1)) {
          if (as.some((x) => bs.some((y) => meet(x, y)))) out.push(`${name}: ${a} over ${b}`);
        }
      });
      const edge = button.getBoundingClientRect().right;
      if ([...words(title), ...words(summary)].some((r) => r.right > edge + 0.5)) {
        out.push(`${name}: past its button`);
      }
      const rowEdge = row?.getBoundingClientRect().right ?? Number.POSITIVE_INFINITY;
      if (boxes(moves).some((r) => r.right > rowEdge + 0.5))
        out.push(`${name}: moves past its row`);
    }
    return out;
  });
}

/**
 * Play's card headings (DS-001 PlaySection): the name, the folded summary and
 * Spellcasting's badges keep each word whole, and short of room drop to a
 * line of their own, open or folded. Measured where they once ran into one
 * another: a phone's width as is, with text enlarged and at 200%.
 */
test.describe("Play's card headings", () => {
  for (const [when, width, extra] of [
    ['at 320 CSS px', 320, ''],
    ['at 375 CSS px with text at 150%', 375, 'html { font-size: 150% !important; }'],
    ['at 320 CSS px with text at 200%', 320, 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`draw no word over another, open or folded, ${when}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      const id = await setUpPactCaster(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await expect(page.getByRole('button', { name: 'Spellcasting', exact: true })).toBeVisible();
      await expect(page.getByText(/^Save DC/).first()).toBeVisible();
      await animationsSettled(page);
      expect(await headingOverlaps(page)).toEqual([]);

      const open = page.locator('h2 > button[aria-expanded="true"]');
      while ((await open.count()) > 0) await open.first().click();
      await expect(
        page.getByRole('button', { name: /^Spellcasting \d+ slots? left$/ }),
      ).toBeVisible();
      await animationsSettled(page);
      expect(await headingOverlaps(page)).toEqual([]);
    });
  }

  // Plan PR 17: in reorder mode each heading row ends with the card's Move up
  // and Move down, which drop below the heading, never over it or past the
  // screen, open or folded.
  for (const [when, extra] of [
    ['at 320 CSS px', ''],
    ['at 320 CSS px with text at 200%', 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`draw no word over another in reorder mode, open or folded, ${when}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 740 });
      const id = await setUpPactCaster(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await expect(page.getByText(/^Save DC/).first()).toBeVisible();
      await sheetMenuButton(page).click();
      await page.getByRole('menuitemcheckbox', { name: 'Reorder cards' }).click();
      await expect(page.getByRole('heading', { name: 'Reorder cards', exact: true })).toBeFocused();
      const moves = page.getByRole('button', { name: /^Move .* (up|down)$/ });
      expect(await moves.count(), 'move buttons').toBeGreaterThan(4);
      await animationsSettled(page);
      expect(await headingOverlaps(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );

      const open = page.locator('h2 > button[aria-expanded="true"]');
      while ((await open.count()) > 0) await open.first().click();
      await expect(
        page.getByRole('button', { name: /^Spellcasting \d+ slots? left$/ }),
      ).toBeVisible();
      await animationsSettled(page);
      expect(await headingOverlaps(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    });
  }
});

/**
 * The caster as a Feyborn, whose daily spells each hold their own pips on
 * their row under "Innate & granted spells": one a day, and three a day of a
 * reaction, one of them spent, beside long names and a DC and dice. Returns
 * its id.
 */
async function setUpFeyborn(page: Page): Promise<string> {
  const blank = await getCharacter(page, await setUp(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'layout-feyborn';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
  const json = JSON.parse(file.buffer.toString('utf8'));
  const brew = json.homebrew[0].json;
  const spell = (name: string, level: number, unit: string, more = {}) => ({
    name,
    source: 'E2EC',
    level,
    school: 'C',
    time: [{ number: 1, unit }],
    range: { type: 'point', distance: { type: 'feet', amount: 60 } },
    components: { v: true, s: true },
    duration: [{ type: 'instant' }],
    entries: [`${name}.`],
    ...more,
  });
  brew.spell.push(
    spell('Fey Stride', 2, 'bonus'),
    spell("Evard's Grasping Black Tentacles", 4, 'action', {
      savingThrow: ['strength'],
      entries: ['Tentacles deal {@damage 3d6} bludgeoning damage.'],
    }),
    spell('Whispering Wind', 1, 'reaction'),
  );
  brew.race = [
    {
      name: 'Feyborn',
      source: 'E2EC',
      size: ['M'],
      speed: 30,
      additionalSpells: [
        {
          ability: 'cha',
          innate: {
            '1': {
              daily: {
                '1e': ['fey stride|e2ec', "evard's grasping black tentacles|e2ec"],
                '3e': ['whispering wind|e2ec'],
              },
            },
          },
        },
      ],
      entries: ['Fey-touched folk.'],
    },
  ];
  json.character.race = { name: 'Feyborn', source: 'E2EC' };
  json.character.play.resources = [{ key: 'spell:feyborn|e2ec:whispering-wind', used: 1 }];
  await gotoRoster(page);
  await importCharacterFile(page, jsonFile(file.name, json));
  await answerImportPreview(page, previewTitle);
  return id;
}

/**
 * Play's granted spell rows (plan PR 11a): a spell's own pips and their
 * count wrap under where it comes from, inside the card, rather than run off
 * it, and the page never scrolls sideways. Measured on a phone as is, with
 * text enlarged, and at 200%, where the count once ran 100px past the screen.
 */
test.describe("Play's granted spell rows", () => {
  for (const [when, width, extra] of [
    ['at 320 CSS px', 320, ''],
    ['at 375 CSS px with text at 150%', 375, 'html { font-size: 150% !important; }'],
    ['at 320 CSS px with text at 200%', 320, 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`keep their pips and counts inside the card, ${when}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      const id = await setUpFeyborn(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await expect(page.getByRole('button', { name: 'Whispering Wind use 3' })).toBeVisible();
      await expect(page.getByText('2 of 3 per day')).toBeVisible();
      await animationsSettled(page);
      const { by, culprits } = await sidewaysOverflow(page);
      expect(by, `Play scrolls sideways, past: ${culprits.join(', ')}`).toBe(0);
      const card = page
        .locator('[data-grant-row]')
        .first()
        .locator('xpath=ancestor::div[contains(@class, "@container")][1]');
      expect(await pastRightEdge(card)).toEqual([]);
      // A name wraps, never cut short: its words fit the button that holds them.
      const cut = await page.locator('[data-grant-row]').evaluateAll((rows) =>
        rows.flatMap((row) => {
          const name = row.querySelector('button');
          return name !== null && name.scrollWidth > name.clientWidth + 1
            ? [name.textContent ?? '']
            : [];
        }),
      );
      expect(cut, 'granted spell names cut short').toEqual([]);
    });
  }
});

/**
 * The caster as a Wizard 5 with Ritual Casting and three rituals in the book,
 * none prepared, so each is cast only as a ritual: one an action, one that
 * concentrates as well, and one that takes a minute, the widest run of marks a
 * row carries. Returns its id.
 */
async function setUpRitualist(page: Page): Promise<string> {
  const blank = await getCharacter(page, await setUp(page));
  if (blank === undefined) throw new Error('The blank character was not stored');
  const id = 'layout-ritualist';
  const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true });
  const json = JSON.parse(file.buffer.toString('utf8'));
  const brew = json.homebrew[0].json;
  brew.class.push({
    name: 'Wizard',
    source: 'E2EC',
    hd: { number: 1, faces: 6 },
    proficiency: ['int', 'wis'],
    casterProgression: 'full',
    spellcastingAbility: 'int',
    preparedSpells: '<$level$> + <$int_mod$>',
    spellsKnownProgressionFixed: Array(20).fill(2),
    classFeatures: ['Ritual Casting|Wizard|E2EC|1'],
  });
  brew.classFeature.push({
    name: 'Ritual Casting',
    source: 'E2EC',
    className: 'Wizard',
    classSource: 'E2EC',
    level: 1,
    entries: ['Cast a ritual from your spellbook.'],
  });
  const ritual = (name: string, unit: string, amount: number, concentration = false) => ({
    name,
    source: 'E2EC',
    level: 1,
    school: 'D',
    time: [{ number: amount, unit }],
    range: { type: 'point', distance: { type: 'self' } },
    components: { v: true, s: true },
    duration: [
      {
        type: 'timed',
        duration: { type: 'minute', amount: 10 },
        ...(concentration && { concentration }),
      },
    ],
    meta: { ritual: true },
    entries: [`${name}.`],
  });
  const rituals = [
    ritual('Comprehend Languages', 'action', 1),
    ritual('Detect Magic', 'action', 1, true),
    ritual("Leomund's Tiny Hut", 'minute', 1),
  ];
  brew.spell.push(...rituals);
  json.character.classes = [
    { ref: { name: 'Wizard', source: 'E2EC' }, levels: 5, hp: Array(5).fill('avg') },
  ];
  json.character.spellcasting = {
    'wizard|e2ec': { known: rituals.map(({ name, source }) => ({ name, source })), prepared: [] },
  };
  await gotoRoster(page);
  await importCharacterFile(page, jsonFile(file.name, json));
  await answerImportPreview(page, previewTitle);
  return id;
}

/**
 * Play's ritual-only spell rows (round 2, PR 12a): the mark says "Ritual only"
 * in words, and with the row's other marks it stays inside the row, wrapping
 * below the name rather than running past it, at a phone's narrowest and with
 * text at 200%.
 */
test.describe("Play's ritual-only spell rows", () => {
  for (const [when, width, extra] of [
    ['at 320 CSS px', 320, ''],
    ['at 320 CSS px with text at 200%', 320, 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`keep "Ritual only" and their marks inside the row, ${when}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      const id = await setUpRitualist(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      const marks = page.getByRole('img', { name: 'Ritual only', exact: true });
      await expect(marks).toHaveCount(3);
      for (const mark of await marks.all()) await expect(mark).toHaveText('Ritual only');
      await animationsSettled(page);
      const { by, culprits } = await sidewaysOverflow(page);
      expect(by, `Play scrolls sideways, past: ${culprits.join(', ')}`).toBe(0);
      const rows = page.locator('[data-spell-row]').filter({ has: marks });
      await expect(rows).toHaveCount(3);
      for (const row of await rows.all()) {
        expect(await pastRightEdge(row), await row.innerText()).toEqual([]);
        // The mark's words themselves, which its box can hide: a word wider
        // than the box runs past it. (Not the name's, which `truncate` clips
        // by design, while a range still measures it whole.)
        const past = await row.evaluate((el) => {
          const edge = el.getBoundingClientRect().right;
          const mark = el.querySelector('[role="img"][aria-label="Ritual only"]');
          if (mark === null) return ['no mark'];
          const range = document.createRange();
          range.selectNodeContents(mark);
          return [...range.getClientRects()].some((r) => r.width > 0 && r.right > edge + 0.5)
            ? [mark.textContent ?? '']
            : [];
        });
        expect(past, 'the mark’s words past the row').toEqual([]);
      }
    });
  }
});

/**
 * Where a row's mark rail stands against its name, for each row a selector
 * finds: the rail must be inside the row, wholly before the name button, and
 * beside it rather than dropped onto a line of its own; its mark inside it.
 * A wrapping row passes the page-width checks with its rail on a line alone,
 * so only its geometry shows that. Rails that `align` must share one left
 * edge, the column the card is read down. Returns what is wrong, one entry a
 * row.
 */
function railCulprits(page: Page, rows: string, align: boolean): Promise<string[]> {
  return page.evaluate(
    ({ rows, align }) => {
      const out: string[] = [];
      const lefts: number[] = [];
      const found = [...document.querySelectorAll<HTMLElement>(rows)];
      if (found.length === 0) return ['no rows'];
      for (const row of found) {
        const rail = row.querySelector('[data-mark-rail]');
        const name = row.querySelector('button');
        const label = name?.textContent ?? row.textContent ?? '';
        if (rail === null || name === null) {
          out.push(`${label}: no rail or name`);
          continue;
        }
        const r = rail.getBoundingClientRect();
        const n = name.getBoundingClientRect();
        const w = row.getBoundingClientRect();
        lefts.push(r.left);
        if (r.width < 15.5) out.push(`${label}: rail ${String(r.width)}px wide`);
        if (r.left < w.left - 0.5 || r.right > w.right + 0.5)
          out.push(`${label}: rail outside row`);
        if (r.right > n.left + 0.5) out.push(`${label}: rail not before the name`);
        if (r.bottom <= n.top + 0.5 || r.top >= n.bottom - 0.5)
          out.push(`${label}: rail not beside the name`);
        const mark = rail.querySelector('svg')?.getBoundingClientRect();
        if (
          mark !== undefined &&
          (mark.left < r.left - 0.5 ||
            mark.right > r.right + 0.5 ||
            mark.top < r.top - 0.5 ||
            mark.bottom > r.bottom + 0.5)
        )
          out.push(`${label}: mark outside its rail`);
      }
      if (align && Math.max(...lefts) - Math.min(...lefts) > 0.5)
        out.push(`rails not in one column: ${lefts.map((x) => x.toFixed(1)).join(', ')}`);
      return out;
    },
    { rows, align },
  );
}

/**
 * The mark rail (round 2, PR 15): a Play spell row and a granted spell's row
 * lead with the turn-economy mark in a 16px column of its own. At a phone's
 * narrowest and with text at 200% the rail stays beside the name, inside the
 * row, and on a spell card in one column, with a longer cast's rail empty.
 */
test.describe("Play's mark rail", () => {
  for (const [when, extra] of [
    ['at 320 CSS px', ''],
    ['at 320 CSS px with text at 200%', 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`stands before each spell's name, in one column, ${when}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 740 });
      const id = await setUpSpellFilters(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await expect(page.locator('[data-spell-row]')).toHaveCount(7);
      await animationsSettled(page);
      const { by, culprits } = await sidewaysOverflow(page);
      expect(by, `Play scrolls sideways, past: ${culprits.join(', ')}`).toBe(0);
      expect(await railCulprits(page, '[data-spell-row]', true)).toEqual([]);
      // A minute's cast leaves its rail empty; the rest carry a mark.
      const stoneward = page.locator('[data-spell-row]').filter({ hasText: 'Stoneward' });
      await expect(stoneward.locator('[data-mark-rail] svg')).toHaveCount(0);
      await expect(page.locator('[data-spell-row] [data-mark-rail] svg')).toHaveCount(6);
    });

    test(`stands before each granted spell's name ${when}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 740 });
      const id = await setUpFeyborn(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      await expect(page.locator('[data-grant-row]')).toHaveCount(3);
      await animationsSettled(page);
      const { by, culprits } = await sidewaysOverflow(page);
      expect(by, `Play scrolls sideways, past: ${culprits.join(', ')}`).toBe(0);
      expect(await railCulprits(page, '[data-grant-row]', true)).toEqual([]);
    });
  }
});

/**
 * A leveled attack spell's chip says "Cast · Atk +N" (round 2, PR 21), the
 * longest a spell attack chip reads. At a phone's narrowest and with text at
 * 200% its words stay inside the chip, and the chip and its damage inside the
 * row: the chip breaks after "Cast ·" and takes two lines rather than run past.
 */
test.describe("Play's Cast · Atk chip", () => {
  for (const [when, extra] of [
    ['at 320 CSS px', ''],
    ['at 320 CSS px with text at 200%', 'html { font-size: 200% !important; }'],
  ] as const) {
    test(`keeps "Cast · Atk" inside its chip and row ${when}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 740 });
      const id = await setUpFilled(page);
      await gotoSheetTab(page, id, 'Play');
      await applyMeasuredFont(page, extra);
      const chip = page.getByRole('button', { name: /^Cast · Atk \+\d+$/ });
      await expect(chip).toHaveCount(1);
      await animationsSettled(page);
      const { by, culprits } = await sidewaysOverflow(page);
      expect(by, `Play scrolls sideways, past: ${culprits.join(', ')}`).toBe(0);
      const row = page.locator('[data-spell-row]').filter({ has: chip });
      expect(await pastRightEdge(row), await row.innerText()).toEqual([]);
      // The chip's words themselves, which `pastRightEdge` cannot see: on a row
      // too narrow for the whole label it takes two lines, inside the chip.
      expect(await textOutsidePill(chip), 'the chip’s words past the chip').toBe(false);
    });
  }
});

/**
 * A point pool's exact amount (plan PR 11a), opened from its number in
 * Resources: with text at 200% on a short screen, the sheet keeps its top on
 * screen and scrolls its field rather than push Set off the bottom.
 */
test.describe("a point pool's exact amount", () => {
  // In landscape the room under the heading, capped as every sheet is, is
  // shorter than the field at 200%: it shows in part and scrolls, and Set
  // stays whole. So there the field is used rather than measured whole.
  for (const [when, width, height, fieldRatio] of [
    ['at 320 by 640', 320, 640, 1],
    ['on a phone in landscape', 851, 393, 0],
  ] as const) {
    test(`keeps its field and Set in reach with text at 200%, ${when}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const id = await setUpFeyborn(page);
      await gotoSheetTab(page, id, 'Play');
      await page.getByRole('button', { name: /^13 \/ 13 Sorcery Points left$/ }).click();
      const sheet = page.getByRole('dialog', { name: 'Sorcery Points' });
      await expect(sheet).toBeVisible();
      await applyMeasuredFont(page, 'html { font-size: 200% !important; }');
      await animationsSettled(page);
      expect((await box(sheet)).y, "the sheet's top").toBeGreaterThanOrEqual(0);
      const field = sheet.getByRole('textbox', { name: 'Left' });
      await field.scrollIntoViewIfNeeded();
      await expect(field).toBeInViewport({ ratio: fieldRatio });
      await field.fill('5');
      const set = sheet.getByRole('button', { name: 'Set to 5 of 13' });
      await set.scrollIntoViewIfNeeded();
      await expect(set).toBeInViewport({ ratio: 1 });
      await set.click();
      await expect(page.getByRole('button', { name: '5 / 13 Sorcery Points left' })).toBeVisible();
    });
  }
});

/** Spells in the landscape walk of a long list, enough that most are not rendered at once. */
const LONG_LIST = 150;

/**
 * The Play tab from `lg`: its first column stays in sight under the sticky
 * header as the second scrolls, and one taller than the screen moves with
 * the page either way until an edge shows, then stays (stickyColumn.ts, an
 * owner decision of 2026-12-03). Stuck by its foot, plain sticky left a
 * control in its hidden top out of sight when Shift+Tab moved to it.
 */
test.describe("the Play tab's first column from lg", () => {
  /**
   * The caster with 40 spells known, a long second column. `tall` makes the
   * first column taller than the screen: Haste's extra tile and, at 0 HP (or
   * `hp`), the death saves. It has no conditions, so no cue lines either, and
   * `hp` hit points if given. `saves` puts the saving throws on Play too.
   */
  async function setUpColumns(
    page: Page,
    tall: boolean,
    hp?: number,
    saves = false,
  ): Promise<string> {
    const blank = await getCharacter(page, await setUp(page));
    if (blank === undefined) throw new Error('The blank character was not stored');
    const id = 'layout-columns';
    const known = Array.from({ length: 40 }, (_, i) => ({
      name: `Column Spell ${i + 1}`,
      source: 'E2EC',
    }));
    const { file, previewTitle } = casterFile(blank, id, 'Vela Quill', { filled: true, known });
    const json = JSON.parse(file.buffer.toString('utf8'));
    const play = json.character.play;
    play.conditions = [];
    if (tall) {
      play.activeEffects = [
        {
          id: 'haste',
          name: 'Haste',
          parts: [{ kind: 'extraAction', label: 'Haste action', note: 'Attack, Dash or Hide' }],
        },
      ];
    }
    const at = hp ?? (tall ? 0 : undefined);
    if (at !== undefined) {
      play.currentHp = at;
      play.hpInitialized = true;
    }
    await gotoRoster(page);
    if (saves) await showSavesOnPlay(page);
    await importCharacterFile(page, jsonFile(file.name, json));
    await answerImportPreview(page, previewTitle);
    return id;
  }

  const column = (page: Page) => page.locator('[data-play-column]');
  const topOf = (locator: Locator) => locator.evaluate((el) => el.getBoundingClientRect().top);
  const headerFoot = (page: Page) =>
    page.getByRole('banner').evaluate((el) => el.getBoundingClientRect().bottom);
  const toEnd = (page: Page) =>
    page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  /** Within a pixel of `want`, once the page has settled. */
  const near = async (read: () => Promise<number>, want: number, what: string) =>
    expect
      .poll(async () => Math.abs((await read()) - want), { message: what })
      .toBeLessThanOrEqual(1);

  /**
   * Presses `key` while focus stays in `region`; each control it left out of
   * sight. Each is judged as the next frame paints it: a focus scroll fires
   * its `scroll` event, which moves the column after a turn, only at the next
   * rendering step, and an animation frame runs after those events and
   * before the paint. Read sooner, a state that is never drawn.
   */
  async function walk(page: Page, region: Locator, key: 'Tab' | 'Shift+Tab') {
    const hidden: string[] = [];
    let steps = 0;
    for (; steps < 200; steps++) {
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
      const at = await focusInSight(region);
      if (!at.inside) break;
      if (at.hidden !== '') hidden.push(at.hidden);
      await page.keyboard.press(key);
    }
    // HP, death saves, the tiles, the turn and the rests: well over ten.
    expect(steps, `the ${key} walk moved through the column`).toBeGreaterThan(10);
    return hidden;
  }

  /**
   * Sets the screen 1440 wide and as high as puts the column's line where a
   * test needs it: `over` px taller than the room under the header (the
   * "taller than the screen" line below), or under it when negative. The
   * column's height is measured, not assumed, so a card that changes height
   * moves the screen with it, and reopens the tab at that size. Returns the
   * height chosen.
   */
  async function screenFor(page: Page, id: string, height: number, over: number) {
    const screen = Math.round(height + (await headerFoot(page)) + 20 - over);
    await page.setViewportSize({ width: 1440, height: screen });
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    return screen;
  }

  /** The column's height now. */
  const heightOf = (col: Locator) => col.evaluate((el) => el.getBoundingClientRect().height);

  for (const [size, tall, saves] of [
    [{ width: 1280, height: 720 }, true, false],
    [{ width: 1440, height: 900 }, true, false],
    // Room to spare either way of the line, whatever the fonts.
    [{ width: 1440, height: 1000 }, false, false],
    // The narrowest two-column width.
    [{ width: 1024, height: 768 }, true, false],
    // The saving throws on Play: six more controls in the column.
    [{ width: 1280, height: 720 }, true, true],
    [{ width: 1440, height: 900 }, true, true],
  ] as const) {
    test(`${tall ? 'taller than' : 'fits'} the screen at ${size.width} by ${size.height}${saves ? ', saving throws on' : ''}: every control in reach either way`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      const id = await setUpColumns(page, tall, undefined, saves);
      await gotoSheetTab(page, id, 'Play');
      await animationsSettled(page);
      const col = column(page);
      const longRest = col.getByRole('button', { name: 'Long rest', exact: true });
      await expect(longRest).toBeVisible();
      await expect(col.getByRole('heading', { name: 'Saving throws' })).toHaveCount(saves ? 1 : 0);
      const foot = await headerFoot(page);
      const height = await col.evaluate((el) => el.getBoundingClientRect().height);
      const pageHeight = () => page.evaluate(() => document.documentElement.scrollHeight);
      const before = await pageHeight();
      // Which case this is, so neither passes for want of the other.
      expect(height > size.height - foot - 20, 'taller than the screen').toBe(tall);

      // At the end of the page: the column's foot whole on screen (the sheet's
      // dice button is in the header, so nothing floats over it); a column
      // that fits is still stuck under the header.
      await toEnd(page);
      await expect(longRest).toBeInViewport({ ratio: 1 });
      if (tall) {
        await near(async () => (await box(col)).y + height, size.height - 16, 'foot at the end');
        await expect(col.getByRole('button', { name: /^Haste action/ })).toBeInViewport({
          ratio: 1,
        });
      } else {
        await near(() => topOf(col), foot + 4, 'top under the header at the end');
      }

      // Back up by keyboard from its last control, then down from the top.
      await longRest.focus();
      expect(await walk(page, col, 'Shift+Tab'), 'Shift+Tab from the end').toEqual([]);
      await page.evaluate(() => window.scrollTo(0, 0));
      await col.getByRole('button').first().focus();
      expect(await walk(page, col, 'Tab'), 'Tab from the top').toEqual([]);
      if (!tall) return;

      // By wheel: from the end, the page turning up brings the column down
      // with it at once, until its top stops under the header; turning down
      // takes it up with the page again.
      await toEnd(page);
      await page.mouse.move(size.width - 100, size.height / 2);
      const stuck = size.height - 16 - height;
      await near(() => topOf(col), stuck, 'stuck by its foot');
      // How far it moves between its two stops: each wheel turn stays short
      // of the far one, so the column moves with the page all the way.
      const travel = foot + 4 - stuck;
      expect(travel, 'room to move between its stops').toBeGreaterThan(80);
      const step = Math.min(150, Math.round(travel - 30));
      await page.mouse.wheel(0, -step);
      await near(() => topOf(col), stuck + step, 'down with the page');
      await page.mouse.wheel(0, -1000);
      await near(() => topOf(col), foot + 4, 'stuck by its top');
      await expect(col.getByRole('button').first()).toBeInViewport({ ratio: 1 });
      await page.mouse.wheel(0, step);
      await near(() => topOf(col), foot + 4 - step, 'up with the page');
      // Where the column's place moved, the page kept its length.
      expect(await pageHeight(), 'the page grew').toBe(before);
    });
  }

  test("a second-column card folded near the page's end keeps its heading in sight", async ({
    page,
  }) => {
    // Folding the last card shortens the page under the heading just pressed:
    // the page must not scroll it away.
    await page.setViewportSize({ width: 1280, height: 720 });
    const id = await setUpColumns(page, true);
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    const fold = page.locator('h2 > button[aria-expanded]').last();
    // Its heading a third of the way down the screen, the card's foot below it.
    await fold.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 240));
    await animationsSettled(page);
    await expect(fold).toBeInViewport({ ratio: 1 });
    const pageHeight = () => page.evaluate(() => document.documentElement.scrollHeight);
    const before = await pageHeight();
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(await pageHeight(), 'the page got shorter').toBeLessThan(before);
    await expect(fold).toBeInViewport({ ratio: 1 });
    await expect(fold).toBeFocused();
  });

  test('a column that stops fitting without a scroll keeps its top, and the control pressed', async ({
    page,
  }) => {
    // At 1 HP, one point of damage brings the death saves in: the column
    // grows past the screen while stuck under the header, partway down the
    // spells. It stays put rather than jumping up to stick by its foot, under
    // the header the button just pressed. (Near the end of the page there is
    // no room below it in its cell to keep its top: its foot must show there.)
    // The screen is set so it fits by 75px before; the death saves, about
    // 165px, put it about 90px over after.
    await page.setViewportSize({ width: 1440, height: 960 });
    const id = await setUpColumns(page, false, 1);
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    const col = column(page);
    const screen = await screenFor(page, id, await heightOf(col), -75);
    const foot = await headerFoot(page);
    await page.evaluate(() => window.scrollTo(0, 800));
    await near(() => topOf(col), foot + 4, 'stuck by its top');
    const damage = col.getByRole('button', { name: 'Damage 1 hit point' });
    await damage.focus();
    await page.keyboard.press('Enter');
    await expect(col.getByRole('button', { name: 'Death save fail 1' })).toBeVisible();
    await near(() => topOf(col), foot + 4, 'still under the header');
    expect(await focusInSight(col)).toEqual({ inside: true, hidden: '' });
    // Its foot, now below the screen, comes up with the page as it scrolls.
    const height = await col.evaluate((el) => el.getBoundingClientRect().height);
    expect(height, 'taller than the screen now').toBeGreaterThan(screen - foot - 20);
    await page.mouse.move(1340, screen / 2);
    await page.mouse.wheel(0, 2000);
    await near(async () => (await topOf(col)) + height, screen - 16, 'its foot shows at the end');
  });

  test('one stuck by its foot keeps its top as it grows, and the control pressed', async ({
    page,
  }) => {
    // With Haste the column is set 30px taller than the screen at 1 HP
    // already, so partway down the spells it is stuck by its foot, Damage
    // near the top of the screen. Still stuck by its foot, the death saves
    // coming in would raise it, and Damage, by all they add: off the screen.
    await page.setViewportSize({ width: 1440, height: 900 });
    const id = await setUpColumns(page, true, 1);
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    const col = column(page);
    const screen = await screenFor(page, id, await heightOf(col), 30);
    const foot = await headerFoot(page);
    const before = await heightOf(col);
    expect(before, 'taller than the screen').toBeGreaterThan(screen - foot - 20);
    await page.mouse.move(1340, screen / 2);
    await page.mouse.wheel(0, 1000);
    const stuck = screen - 16 - before;
    await near(() => topOf(col), stuck, 'stuck by its foot');
    const damage = col.getByRole('button', { name: 'Damage 1 hit point' });
    await damage.focus();
    const pressedAt = await topOf(damage);
    await page.keyboard.press('Enter');
    await expect(col.getByRole('button', { name: 'Death save fail 1' })).toBeVisible();
    const after = await col.evaluate((el) => el.getBoundingClientRect().height);
    expect(after - before, 'the death saves came in').toBeGreaterThan(100);
    await near(() => topOf(col), stuck, 'its top kept');
    await near(() => topOf(damage), pressedAt, 'Damage where it was pressed');
    await expect(damage).toBeFocused();
    // Down the page, it is stuck by its new foot.
    await page.mouse.wheel(0, 2000);
    await near(async () => (await topOf(col)) + after, screen - 16, 'its foot shows at the end');
  });

  test('one stuck by its foot that loses the saving throws to Hide keeps the next control in sight', async ({
    page,
  }) => {
    // Hide shrinks the column with no scroll, and hands focus to the next
    // card's first control (Inspiration). Stuck by its foot, the column
    // keeps its foot at the screen's foot, so Inspiration stays where it was
    // and in sight.
    // The screen is set by the column without the strip, 30px over: still
    // taller than the screen once Hide takes the strip away.
    await page.setViewportSize({ width: 1440, height: 900 });
    const id = await setUpColumns(page, true, 1);
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    const col = column(page);
    const without = await heightOf(col);
    await showSavesOnPlay(page);
    const screen = await screenFor(page, id, without, 30);
    await expect(col.getByRole('heading', { name: 'Saving throws' })).toBeVisible();
    const foot = await headerFoot(page);
    await page.mouse.move(1340, screen / 2);
    await page.mouse.wheel(0, 1000);
    const before = await heightOf(col);
    await near(async () => (await topOf(col)) + before, screen - 16, 'stuck by its foot');
    const inspiration = col.getByRole('button', { name: 'Inspiration' });
    const inspirationAt = await topOf(inspiration);
    const hide = col.getByRole('button', { name: 'Hide saving throws' });
    // Clear of the header, so focusing it scrolls nothing and the page has
    // not turned up: the column is still stuck by its foot as Hide shrinks it.
    expect(await topOf(hide), 'Hide below the header').toBeGreaterThan(foot);
    await hide.focus();
    await expect(hide).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(col.getByRole('heading', { name: 'Saving throws' })).toHaveCount(0);
    await expect(inspiration).toBeFocused();
    const after = await col.evaluate((el) => el.getBoundingClientRect().height);
    expect(before - after, 'the strip went').toBeGreaterThan(80);
    // Still taller than the screen, so this is the shrink of one stuck by its foot.
    expect(after, 'still taller than the screen').toBeGreaterThan(screen - foot - 20);
    await near(async () => (await topOf(col)) + after, screen - 16, 'its foot kept');
    await near(() => topOf(inspiration), inspirationAt, 'Inspiration where it was');
    expect(await focusInSight(col)).toEqual({ inside: true, hidden: '' });
  });

  test('on a short wide screen it scrolls away with the page, as the header does', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    const id = await setUpColumns(page, true);
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    const col = column(page);
    await expect(col.getByRole('button', { name: 'Long rest', exact: true })).toBeVisible();
    expect(await col.evaluate((el) => getComputedStyle(el).position)).toBe('static');
    const before = await topOf(col);
    await page.mouse.move(1180, 240);
    await page.mouse.wheel(0, 300);
    await near(() => topOf(col), before - 300, 'moved with the page');
  });
});

test.describe('landscape on a phone', () => {
  test.use({ viewport: { width: 851, height: 393 } });

  for (const tab of Object.keys(SHEET_PAGES) as SheetPage[]) {
    test(`sheet ${tab}: the header and tab bar leave the page in sight`, async ({ page }) => {
      const id = await setUp(page);
      // A condition on, so the header carries the condition strip's row on
      // every tab: its tallest.
      await addConditions(page, id, ['Poisoned']);
      await gotoSheetTab(page, id, tab);
      await animationsSettled(page);

      const header = page.getByRole('banner');
      const heading = page.getByRole('heading', { level: 1 });
      const main = page.getByRole('main');
      const h = await box(header);
      const nav = await box(tabBar(page));
      const h1 = await box(heading);
      // The name is whole on screen and clear of the tab bar, and the page's
      // own content starts below the header with room above the tab bar.
      await expect(heading).toBeInViewport({ ratio: 1 });
      expect(overlaps(h1, nav), 'the tab bar covers the heading').toBe(false);
      const content = await main.evaluate((el) => {
        const first = [...el.querySelectorAll('*')].find((c) => c.getClientRects().length > 0);
        return first?.getBoundingClientRect().top ?? el.getBoundingClientRect().top;
      });
      expect(content, 'the content starts below the header').toBeGreaterThanOrEqual(
        h.y + h.height - 1,
      );
      expect(nav.y - (h.y + h.height), 'room for content between the bars').toBeGreaterThan(
        393 / 2,
      );

      expect(await hiddenWhileFocused(page, main)).toEqual([]);
    });
  }

  test('sheet Play, scrolled: the header goes with the page, only the tab bar stays', async ({
    page,
  }) => {
    const id = await setUp(page);
    await addConditions(page, id, ['Poisoned']);
    await gotoSheetTab(page, id, 'Play');
    await animationsSettled(page);
    // Sticky, the header and the tab bar held 41% of a 400px screen (a laptop
    // at 200% zoom) for as long as the page was scrolled.
    await page.mouse.wheel(0, 600);
    const header = page.getByRole('banner');
    await expect(header).not.toBeInViewport();
    const nav = await box(tabBar(page));
    expect(nav.height / 393, 'the tab bar alone').toBeLessThan(0.25);
    // What sticks under the header (Build's and Items' bars) and the scroll
    // padding read its height as nothing while it does not stick.
    expect(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--sheet-header-h').trim(),
      ),
    ).toBe('0px');
  });

  test('the roster and Settings: focus clears the app nav', async ({ page }) => {
    await setUp(page);
    for (const url of ['/', '/settings']) {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await animationsSettled(page);
      expect(await hiddenWhileFocused(page, page.getByRole('main')), url).toEqual([]);
    }
  });

  test('a long library list: focus clears the app nav, all the way down and back', async ({
    page,
    mirror,
  }) => {
    // About 310 presses, each with a check in the page.
    test.slow();
    // Rows the window has not reached yet are rendered as Tab arrives, and
    // drawn by transform: the html scroll padding must still keep the row
    // Tab scrolls to clear of the bottom nav.
    mirror.setBodies(() => manySpells(LONG_LIST));
    await setUp(page);
    await page.goto('/library/spell');
    const main = page.getByRole('main');
    await expect(main.getByText(String(LONG_LIST), { exact: true })).toBeVisible();
    await animationsSettled(page);
    // Every row down and every row back up, so the walk provably reached
    // the end of the list rather than stopping where the rendered rows did.
    expect(await hiddenWhileFocused(page, main, 2 * LONG_LIST)).toEqual([]);
  });
});
