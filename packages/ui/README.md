# @prb/ui

The shared UI package of the WBPRB portal (`apps/portal`) and the admin console (`apps/console`).
Roadmap item R1-38, phase B. The package comes from the design system "WBPRB Candidate Portal"
(`docs/design-system/`) and the approved phase A mockups (`docs/ux/`).

This file is written in ASD-STE100 Simplified Technical English.

## What the package holds

- **React components** (`src/`, built with `tsc` to `dist/`): the 23 components of the design
  system, the portal shell (`PortalShell`, `UtilityBar`, `PortalHeader`, `MenuButton`,
  `PortalFooter`), the form-step frame (`FormStepFrame`), the console shell (`ConsoleShell`,
  `ConsoleSideNav`, `DriveSwitch`), `FigureRow`, `EligibilityList` and `Icon`.
- **Layout-A components** (`src/layout/`, roadmap item R1-58, revamp design §6): `ApplicationStrip`,
  `HorizontalStepper`, `FieldGrid` and `FieldGridItem` (with `fieldSpan`, the span of a field from
  its type), `StepCard`, `GroupHeading`, `ReadOnlyField`, `SideColumn` (with `EligibilityCard` and
  `HelpCard`) and `WorkspaceLayout`. The root of each component has the class `rb-compact`: the
  compact field and text sizes apply only inside it. R1-59 adds `EligibilityTable` (the table of
  `EligibilityCard` alone, for the start card) and makes the Category and Fee pairs of
  `ApplicationStrip` optional (a pair with no value does not show).
- **Sample illustrations** (`src/content/samples/`, R1-60, revamp design §8.8): `SamplePhotoCorrect`,
  `SamplePhotoMistakes`, `SampleSignatureCorrect` and `SampleSignatureWrong`, 4 inline SVGs with
  `role="img"` and a `title` (no person, no photograph, no font); the frames and the red crosses use
  the theme colours. R1-60 also gives `FileUpload` 3 optional props: `replaceLabel`, `headless`
  and `describedBy`.
- **Helpers** (`src/text/`): the translations (`t`), the formatters of numbers, money, dates and
  file sizes, the language paths, the display settings (2 session cookies) and the site settings.
- **Styles** (`src/styles/`): plain CSS with custom properties. No inline `style` attribute: the
  Content-Security-Policy of the apps is `style-src 'self' 'nonce-...'`.
- **Fonts and logo** (`assets/`): 8 WOFF2 files with their 3 licence files (SIL Open Font License
  1.1), and the logo of the Board. `scripts/copy-assets.mjs` copies them to `public/fonts/` and
  `public/logo/` of an app before `next build` and `next dev`.
- **Translations** (`i18n/en.json`, `i18n/bn.json`) and **site settings** (`site-settings.json`).
  Open item before go-live: the Board gives the helpline number, the hours and the e-mail address
  (owner answer Q3 on PR #32, 2026-12-08). Until then these 3 values in `site-settings.json` are
  empty, and the footer does not show the helpline line. Do not put a placeholder number.
- **Gallery fixtures** (`@prb/ui/fixtures`): the sample props of each component (51 fixtures). The
  test-only app `apps/ui-gallery` renders them for the accessibility, contrast, reflow and CSP
  tests. Its route `POST /display` answers 303 to the fixture with the chosen text size and theme
  in the query (the gallery sets no cookie).
- **Test helpers** (`@prb/ui/testing`): the contrast ratio, the 320 px reflow check, the axe tags,
  the font file names.

The package reads no database, makes no network call and decides no permission.

## The order of the style sheets

An app imports 2 files, in this order:

1. `@prb/ui/styles.css` (`src/styles/index.css`). It imports, in this order:
   1. `tokens.css`: the custom properties of `docs/design-system/tokens.json` (generated).
   2. `recipes.css`: the `rb-*` recipes of the design system.
   3. `additions.css`: the rules of the mockups and the corrections of the recipes.
   4. `portal.css` (R1-58): the frame of the candidate portal (the navy row of 56 px with the
      orange menu bar of 38 px, the compact footer, the page width of 1320 px) and the layout-A components. Each
      selector has `.rb-portal`, the class of the `PortalShell` root (`rb-root rb-portal`), so the
      console does not change. The density tokens are on `.rb-portal`, not on `:root`.
2. `@prb/ui/fonts.css`: the 8 `@font-face` rules. Each `url()` is a path from the root of the site
   (`/fonts/...`).

## The look (R1-96)

The look is "Orange and navy" (owner decisions of 2026-12-22). Each rule of a gradient, a shadow or
a new colour starts with `:where(html:not([data-theme='contrast']))`, so High contrast does not
change. In forced colours the browser draws the controls.

- **Sizes:** in the portal, a field and a button are 38 px on a desktop and at least 44 px on a
  phone. The console keeps 48 px.
- **Field icons:** `TextField` and `DateOfBirth` have the optional prop `icon`, the name of an icon of
  `Icon` that shows the type of the content. The icon is `aria-hidden`. A list and an OTP box have
  no icon. The console sets no icon.
- **Field states:** `success` is a text for a value that the server or a field rule confirmed; `error`
  is as before; a read-only box and `ReadOnlyField` have a lock.
- **Show password:** `showPassword` on a `TextField` of type `password` adds the button "Show
  password" / "Hide password". The button shows after the hydration. The form hides the password
  again at its submit.

An app does not define a token or a `.rb-` rule of its own.

## Owner decisions

The package obeys `docs/design-system/OWNER-DECISIONS.md`:

- **No Hindi.** The language switch has English and Bengali only. There is no `body-hi` style and
  no Devanagari font.
- **No withdraw.** After the submission an application is locked. There is no withdraw button, no
  withdraw modal and no withdrawn status. The danger button style is in the package, but it has
  no use now.
- **No third-party font or script.** The fonts are self-hosted files of this package. No file
  loads a font or a script from another host.
- **The console uses the same tokens**, the same fonts and the same `rb-*` styles as the portal.

## Make tokens.css again

`src/styles/tokens.css` is generated from `docs/design-system/tokens.json` and committed. When
`tokens.json` changes, build the package, then run the script:

```sh
pnpm --filter @prb/ui build
node packages/ui/scripts/generate-tokens.mjs
```

The test TC-R1-38-02 fails when `tokens.json` changes and `tokens.css` is not written again.

## The files that the Bengali reader of the Board checks

All texts of the portal are in 2 files, one for each language (owner answer 3):

- `i18n/en.json`: the English texts.
- `i18n/bn.json`: the Bengali texts, with the same keys.

The Bengali reader of the Board checks `i18n/bn.json` against `i18n/en.json`. A test makes sure
that the 2 files have the same keys and no empty value. Open item before go-live: this check is
not done yet (owner answer Q7 on PR #32, 2026-12-08).
