# Themes: architecture

All five planned phases shipped together in #497 (2026-11-25). This file keeps
its old name because code comments cite it ("docs/theming-plan.md, phase 4");
it is now a short map of what was built and where it lives. The file format
for people who make themes is [theme-format.md](theme-format.md).

## Decisions

- A theme is a full reskin in the VS Code sense: the look is free, the layout
  is fixed. It changes colours, fonts, weights, borders, corners, shadows, the
  icon stroke and a few decor choices. It never changes spacing, tap targets,
  text sizes, the focus ring or motion.
- Themes are files with a closed vocabulary, not CSS.
- Built-in themes are held to the design system's contrast rules and the axe
  gate. Themes people make are validated for safety and layout, never for
  looks.
- No in-app gallery and no server storage. Themes live on the device and
  travel as `.json` files or as links.
- Out of scope: spacing, tap targets, text sizes, layout, motion, per-character
  themes, uploaded fonts (would need `FontFace` from bytes in IndexedDB, and
  could not travel in a share link).

## Where each part lives

- **Vocabulary** (`src/theme/vocabulary.ts`): the closed list of themeable
  tokens (`VOCABULARY`), each with a kind and bounds. One source for the
  validator, the editor and the completeness tests.
- **Built-in themes are CSS** (`src/styles/themes.css`): one rule per theme,
  `[data-theme="<id>"]`, plus shared rules for condition hues. CSS is the
  source of truth, so first paint needs no JavaScript beyond setting
  `data-theme`. Tailwind reads the tokens through `@theme inline` in
  `src/styles/app.css`, so a subtree with its own `data-theme` draws in that
  theme (the picker's miniatures rely on this).
- **Registry** (`src/theme/builtins.ts`): id, label, scheme, page colour and
  decor choices of each built-in (Light, Dark, Parchment, Modern, High
  contrast). `public/theme-boot.js` repeats the id to page colour map, and
  `src/lib/theme.test.ts` keeps the two in step.
- **Theme files** (`src/theme/file.ts`): the reader and validator. `base` is a
  built-in id that fills every token the file leaves out. An unknown key or a
  bad value is dropped and named in the preview.
- **Fonts** (`src/theme/fonts.ts`): the font ids a file may name. Built-in
  faces are imported in `src/main.tsx` and precached. Library faces
  (`src/theme/libraryFaces.ts`, `src/theme/libraryFonts.ts`) are loaded with
  the FontFace API only when a theme names one, and kept by a cache-first
  route; a test fails if a library face reaches the precache.
- **Saving and drawing** (`src/lib/theme.ts`): the choice (`system`, a
  built-in id or `custom:<id>`), saved themes, applying one by setting
  `data-theme` to the base and each override with `style.setProperty` (which
  `style-src` does not gate). Storage keys: `cast-guidance:theme`,
  `cast-guidance:themes`, `cast-guidance:theme-applied` (the resolved values
  the boot script needs) and `cast-guidance:theme-draft`.
- **Boot script** (`public/theme-boot.js`): applies the choice before first
  paint, checks the cached custom theme loosely again, and handles
  `?theme=reset`. The manifest's "Reset theme" shortcut (`pwa.manifest.ts`)
  opens the same address for the installed app.
- **Links** (`src/theme/link.ts`): `<origin>/settings#theme=1.<payload>`, the
  file as JSON, deflated and base64url. It sits in the hash, so it never
  reaches a server.
- **Importing and trying** (`src/features/settings/ThemeFiles.tsx`,
  `src/ui/ThemeKeepBanner.tsx`; phase 3): a preview sheet, then the theme is
  drawn in this tab only until Keep is pressed. It reverts after 30 seconds.
  Settings' Appearance section is always drawn in a built-in theme, so the
  way back stays readable.
- **Editor** (phase 4: `src/features/settings/ThemeEditorPage.tsx`,
  `themeEditor/`, `src/theme/draft.ts`, `src/theme/derive.ts`): routes
  `/settings/theme` and `/settings/theme/<id>`. The draft is a valid theme
  file at every step and never touches `<html>`; the sample draws it in its
  own subtree. `derive.ts` moves related tokens together until one is set by
  hand.
- **Decor and more fonts** (phase 5: `src/styles/decor.css`, `texture` and
  `frame` choice tokens, `tracking-display`): a choice is an attribute
  (`data-cg-texture`, `data-cg-frame`) that decor.css turns into inherited
  variables, and `cardClass` carries the `cg-card` hook. The axe gate scans
  with textures off, and `src/styles/contrast.test.ts` holds text on a
  textured page to 4.5:1.

## Guarantees the tests hold

- Every built-in defines every vocabulary token (`src/styles/contrast.test.ts`,
  `src/theme/vocabulary.test.ts`), and clears the contrast pairs.
- No hard-coded visual utilities or card-shaped class lists without the hooks
  (`src/styles/themeScan.test.ts`, `src/styles/classScan.test.ts`).
- The boot script and the module agree for custom choices and the reset
  address (`src/lib/theme.test.ts`).
- E2E: `e2e/specs/theme.spec.ts` covers picking, importing, share links, the
  revert, `?theme=reset`, the editor and decor. The axe and layout specs run
  every built-in theme.
