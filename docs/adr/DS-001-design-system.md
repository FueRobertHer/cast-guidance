# DS-001: The Cast Guidance design system

- **Status:** Adopted, 2026-11-02, by the owner, as the look every screen follows. Built: the foundation in #182 (tokens, themes, fonts, controls, shells), the screens moved onto it in #183 to #187, the temporary colour aliases removed in #192, and a full review pass in #214 (2026-11-04). It stays in use: each design round since has revised it, most recently for #570 (2026-12-10).
- **Living design system:** the "Cast Guidance" design system, <https://claude.ai/artifact/DraCQKNmJ3ZaDb8wdUaDHs>, private to the owner. It holds the brand book (its README), a card and a README for each component, the tokens, and the icon and logo files. It stays the owner's working reference for design rounds; this file is what the repository needs to read the code.

"DS-001" in the code cites the design system. Bare, it cites a rule of the brand book ("a `guide` banner (DS-001)"); with a name, "DS-001 SpellRow" or the short "DS SpellRow", it cites one section: a component's README, a brand book section, or a showcase screen. This file records what DS-001 is, the rules the code relies on, and an index of every section the code cites. It does not copy the design system.

## How it is kept

- **Design first.** A round revises the design system before the code: each new or changed part is marked "not built yet" there until the PR that builds it merges, and that PR lifts the marker. PR bodies cite the revision by the design system's change number ("DS seq 81", "seq 107 to 111").
- **Departures are said.** A PR that builds something other than what the design system says lists the difference and the reason under its own heading ("Deviations from the design artifact", "Where this differs from the design system").
- **Tests hold the rules** that can be checked: `src/styles/contrast.test.ts` (every colour pairing at its ratio, in every built-in theme, and no retired colour name), `src/ui/chipFace.css.test.ts` (the condition motion recipe), `src/styles/classScan.test.ts` (no class Tailwind cannot see), `src/styles/themeScan.test.ts` (classes leave the look to the theme), `src/lib/theme.test.ts` (the boot script and the theme module agree), the E2E axe scan of every screen state in every built-in theme (`e2e/a11y/scan.ts`), and the layout and target-size specs beside it in `e2e/a11y/`.
- **Themes.** The design system defines two themes, dark and light. #497 (2026-11-25) added three more built-ins (Parchment, Modern, High contrast) and theme files people make (`docs/theme-format.md`); the built-ins share the token names and are held to the same pairings (`src/theme/builtins.ts`, `src/styles/themes.css`).

## Rules the code relies on

These are the brand book's rules as the code cites them. The README in the design system has the full text and the reasons.

- **Principles.** The sheet does the arithmetic and the player makes the choices; calm by default, a hue only where it means something; one next step per screen (at most one solid primary button in view; while a `RollToast` shows a primary CTA, the floating `DiceDock` demotes visually to an outline button while keeping its shadow and position); guidance when needed, then out of the way; thumb first.
- **Voice and content** (cited as "Writing"). "You", never "I" or "we"; sentence case everywhere; the books' terms; display numbers take a true minus sign (`src/lib/signed.ts`) while dice expressions keep the hyphen the parser reads; no emoji; one exclamation mark in the app, "Natural 20!"; how to use a control is a first-use tip, dismissed for good, never a line that stays.
- **Colour.** Tokens are `--cg-*` custom properties per theme (`src/styles/app.css`, `src/styles/themes.css`), used through Tailwind utilities named for the token (`bg-surface`, `text-ink-muted`). Grounds: `bg`, `surface`, `surface-raised`, `surface-hover`, divided by `line`, plus `surface-toast` and `line-toast` (aliasing `surface` and `line-strong`, or `ink` in High contrast, in built-ins) and `shadow-toast` (each built-in's floating toast shadow) for floating roll toasts. Text: `ink`, `ink-muted`, and `ink-faint` only for what need not be read. Roles: blue (`brand`, `roll`) is something you do (Parchment gives `roll` its own slate blue `#26476b` and `roll-soft` `#dde6ee`, distinct from its oxblood `brand` and crimson `danger`); `guide` gold is guidance; `danger` is damage and errors; `heal` is healing and success; `arcane` is magic; `ward` is temporary HP. Selection is `ink`, never a hue. Text on `brand` is `on-brand`; text on role-coloured toast CTAs uses `on-roll`, `on-danger` (on `danger-fill`), and `on-heal` (`on-roll` and `on-heal` alias `on-brand` in built-ins). Outlined controls use `line-strong` (3:1). The HP bar is `heal`, then `meter-mid`, then `danger`. Four named exceptions: a condition's own hue on a control it reaches (`src/ui/chipFace.css`); a `heal` ring and up chevrons on a number an effect raises, `danger` and down chevrons on one it lowers; `ward` shields for a defense; and inside `RollToast`, primary CTAs take their step's role fill (`roll` / `on-roll` for d20 rolls and attacks, `danger-fill` / `on-danger` for damage, `heal` / `on-heal` for healing).
- **Retired colour names.** The temporary aliases of the old palette (`surface-2`, `accent`, `white`, `amber-*` and the like) were removed in #192; `contrast.test.ts` fails on any that comes back.
- **Type.** Two families, Literata (`display`, names and titles only) and Atkinson Hyperlegible Next (`sans`), self-hosted. Numbers in tabular figures. Named sizes (`title-page`, `title-sheet`, `body`, `caption`, `label`, `overline`, `tab`); inputs are `input`, 16px, so iOS never zooms; the body line height is the ratio 22/15; the phone tab bar is set in px so every tab stays on screen at 200% text.
- **Space, size and shape.** A 4px grid. What a player taps during play is at least 44px (`tap`); everything else at least 24px. Pips, a row's roll chips, a segmented control's options and text-sized links are smaller on purpose. A control that looks small keeps its 44px through a transparent border (`--tap-inset`), so the focus ring sits 2px off the visible shape. Radii are named for their use (`rounded-chip`, `rounded-control`, `rounded-card`, `rounded-sheet`).
- **Elevation.** Only floating things cast shadows; cards take `shadow-card` in light themes only.
- **Motion.** Motion confirms a result and never decorates; set durations and `ease-arrive`; reduced motion keeps the states without the movement. The one exception: a condition on a control it reaches moves at rest, with a switch in Settings to stop it.
- **States.** Hover and pressed step one fill; selected is a 2px `ink` edge plus a check or an `ink` pill; focus is a 2px ring from `:focus-visible` only; disabled is `ink-faint` on `surface-raised` with a reason nearby (the `unavailable:` variant); an Off toggle is `ink-muted`; a spent use stays visible, hollow and dashed.
- **Iconography.** Lucide for every icon but two drawn for the app, the d20 (`src/ui/D20Icon.tsx`) and the ritual mark (`src/ui/RitualIcon.tsx`). The turn-economy marks (`src/ui/EconomyIcon.tsx`): a flat-top hexagon for an action, Triangle for a bonus action, Diamond for a reaction, ChevronsRight for free; filled while the slot is there to spend. Damage is HeartCrack, healing HeartPlus, temp HP Shield, concentration Brain. A fold's chevron before its words points right while closed and down while open (`src/ui/FoldMark.tsx`); one at the far end of a heading points down, then up. The browser's own triangle and select arrow never show.
- **Logo.** Spark d20, the brand blue on a `#1c1a16` tile; `public/favicon.svg` is the one file, and `scripts/generate-icons.ts` renders the PWA icons from it.
- **Layout patterns.** Section screens open with `title-page` and at most one primary action. The sheet has a sticky header with Edit (which opens Build) over five tabs. Active conditions sit in a strip under the header on every tab. Banners stack in the page under the header, never over it, failures first, and the stack keeps its height while a press is down, so one coming or going never moves a button out from under a finger. Rules open in place, in a bottom sheet. The dice button sits in the sheet's header on every tab, and every d20 roll asks its mode in the roll prompt.
- **Misfire and self-damage.** A volley whose attacks all roll first (Jim's Magic Missile) has no "Roll all at once" switch: Roll says the count, and the note says the rule. When a 1 makes every attack miss, the hit picker picks nothing (a natural 20 included) and shows a callout in `danger-soft` on `rounded-control`, its words in `danger` and its defense line in `ink`, with no exclamation mark. With no hit picked, its one `danger-fill` (`on-danger`) primary button on footer-right takes the damage to the caster in one tap (`Take 3 force damage`, after the defenses that always hold; one that holds only sometimes is named, not applied), beside an outline All missed on footer-left; when the defenses stop all of it, `Done: no damage` sits as an outline button on footer-left with no primary button and changes no HP. The rows stay pickable for a house rule, and then the take button turns outline beside the damage primary button, so the foot never shows two `danger-fill` buttons. The picker closes before the damage lands, so a concentration save it asks keeps the focus.

## What the code cites

Each name as the code writes it, what it is in the design system, and where it is in the app. "Component" means a component card and its README; "brand book" means a section of the README.

| Cited as | In the design system | In the app |
|---|---|---|
| DS-001 (bare) | A rule of the brand book, above | Throughout `src/ui/`, `src/app/` and `src/features/` |
| Badge | Component: a small label that is not a control | `src/ui/Badge.tsx`, `src/ui/SourceBadge.tsx` |
| Banner | Component: a one-line, app-level message in the page | `src/ui/Banner.tsx`, stacked in `src/ui/BannerStack.tsx` by `src/app/AppShell.tsx` |
| BottomSheet | Component: a focused task or detail without leaving the screen | `src/ui/sheet.tsx`; the HP sheet `src/features/sheet/HpSheet.tsx` |
| Button | Component: one action, its variant saying how much it matters | `src/ui/Button.tsx` |
| `caption` and other type names | Brand book, Type | `src/styles/app.css` |
| character card | Component (CharacterCard): one character on the roster | `src/features/characters/CharacterListPage.tsx` |
| Checklist | Component: setup as a few things to do | `src/features/onboarding/GettingStarted.tsx` |
| Conditions | Component: the condition strip under the header | `src/features/sheet/ConditionStrip.tsx` |
| DiceDock | Component: the dice button alone, where rolls start | In the header, `src/features/sheet/SheetLayout.tsx` |
| DiceTray | Component: a bottom sheet for free rolls and the history | `src/features/dice/DiceTray.tsx`, `src/stores/diceTray.ts` |
| FilterChips | Component: chips that narrow a list, any number on | `src/ui/FilterToggles.tsx` (the app's `src/ui/FilterChips.tsx` is the one-choice kind, with counts) |
| Hint (hint) | Component: a short tip for a new player, dismissible for good | `src/ui/Hint.tsx`; the creator's tips in `src/features/creator/` |
| HitPoints | Component: the HP card, and the HP sheet it opens | `src/features/sheet/tabs/play/HpCard.tsx`, `src/features/sheet/HpSheet.tsx` |
| Iconography, Icons | Brand book, Iconography, and the Icons asset group (the d20 and the ritual mark) | `src/ui/D20Icon.tsx`, `src/ui/RitualIcon.tsx`, `src/ui/EconomyIcon.tsx` |
| OptionCard | Component: one of a set of exclusive choices | `src/features/creator/CreatorPage.tsx`, `src/features/creator/ChoicePromptRenderer.tsx`, `src/ui/EntityCardList.tsx` |
| Pips, "Pips README" | Component: a row of limited uses; on Play, spell slots in a compact grid | `src/ui/Pips.tsx`; Play's slot grid in `src/features/sheet/SpellSlots.tsx` |
| PlaySection | Component: a Play card that folds from its heading, which sticks while the card is in view, the jump strip and reorder mode | `src/features/sheet/tabs/play/PlaySection.tsx`, `PlayQuickJump.tsx`, `ReorderBanner.tsx` |
| RollChip | Component: a number you tap to roll | `src/ui/RollChip.tsx`, `src/ui/ChipFace.tsx` |
| RollToast | Component: the roll result, the roll prompt in its place, the batch hit-picker (with a volley's misfire callout and one-tap self-damage), and batch damage toast, sharing one 3-zone shell (`ToastShell`), configurable auto-dismiss (`Auto-dismiss roll results`), and dynamic `NoticeToast` stacking (`--roll-toast-h`) | `src/ui/ToastShell.tsx`, `src/ui/RollToast.tsx`, `src/ui/BatchRollToast.tsx`, `src/ui/RollDetail.tsx`, `src/ui/toastFrame.ts`, `src/stores/rollToastUi.ts`, `src/lib/rollToastDismissPref.ts` |
| SaveStrip | Component: the six saving throws on Play, off until turned on | `src/features/sheet/tabs/play/QuickSavesCard.tsx`, `src/features/sheet/SaveChips.tsx` |
| SegmentedControl | Component: one of two to four modes | `src/ui/SegmentedControl.tsx` |
| SheetHeader | Component: the character's name and the actions about the whole character | `src/features/sheet/SheetLayout.tsx`, `src/features/sheet/SheetMenu.tsx` |
| Snackbar | Component: confirms a change and offers Undo | `src/ui/Snackbar.tsx`, `src/ui/UndoBar.tsx` |
| SpellRow, and its "On Play" part | Component: one spell and the one thing a player does with it; "On Play" is Play's one Spellcasting card | `src/features/sheet/tabs/play/SpellRowLine.tsx` (the row on Play and on Spells), `spellRows.ts`, `SpellcastingCard.tsx`; `src/features/sheet/SpellCastChips.tsx` |
| SpellsScreen | Showcase screen: the Spells tab | `src/features/sheet/YourSpells.tsx` |
| StatStrip | Component: Armor Class, Initiative, Speed and Proficiency in one card | `src/features/sheet/tabs/play/CoreTiles.tsx`, `styles.ts` |
| TabBar | Component: the app's sections or a character's five tabs | `src/app/AppNav.tsx`, `src/features/sheet/SheetLayout.tsx` |
| TextField | Component: typed input; a dropdown shares its field | `src/ui/TextField.tsx`, `src/ui/Select.tsx` |
| ThemePicker | Component: the theme choice in Settings | `src/features/settings/ThemePicker.tsx` |
| ToggleChip | Component: one lasting state, on or off, said in words | `src/ui/ToggleChip.tsx` |
| TurnTracker | Component: This turn's action, bonus action and reaction | `src/features/sheet/tabs/play/TurnCard.tsx` |
| WizardProgress | Component: where a new player is in character creation | `src/features/creator/CreatorPage.tsx` |
| Writing | Brand book, Voice and content | `src/lib/signed.ts` |
| retired colour names | The aliases removed in #192 | `src/styles/contrast.test.ts` |

The Play tab redesign's decisions (Play D1 to D8) were built to these sections; see [play-tab-plan.md](play-tab-plan.md).
