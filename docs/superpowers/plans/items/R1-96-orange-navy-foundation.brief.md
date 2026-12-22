# Lead brief: R1-96 Orange and navy look, part 1 (colours, controls, page frame)

Date: 2026-12-22. Start from the branch `item/R1-96-orange-navy` (cut from `main` 01810dee). It has
this brief, the approved sample and the roadmap rows R1-96 and R1-97.

## Goal

The owner finds the portal dull and its controls flat. On 2026-12-22 the owner approved a new look:
the design sample version 2, **colour set 1 "Orange and navy"**. This item gives the shared UI
package the new colours, the new controls and the new page frame, so that all current pages of the
portal and the console get the new look. It does not build new page content: that is R1-97.

## The approved sample

`docs/design-system/samples/orange-navy/`: `sample.html` (self-contained: open it in a browser; the
pages are `#home`, `#signup`, `#login`, `#dashboard`, `#profile`, `#drives`, `#apply`, `#uploads`,
`#preview`, `#submitted`, `#applications`, `#colours`), and its sources `sample.css` and
`sample.js`. Rules for its use:

- Set 1 is the default (`:root` and `[data-theme=dark]` without `data-pal`). The owner did not
  choose the sets `charcoal` and `light`. Do not build them, and do not build the white review bar.
- The sample is the visual reference, not product code. Build with the tokens, the `rb-*` classes
  and the components of `packages/ui`. Its data is invented.
- Where the sample and an accessibility rule do not agree, the accessibility rule wins. Report it.

## Owner decisions of 2026-12-22

1. Colour set 1: main orange `#b5440c`, navy `#13203b`. All values, Light and Dark, are the custom
   properties at the top of `sample.css`.
2. Text boxes, lists, radio buttons, checkboxes and buttons must not look flat, and each type must
   look different: raised buttons that go down when pressed, inset text boxes, raised lists with an
   orange arrow block, radio buttons and checkboxes that fill with orange inside a full-row button,
   a dashed edge for a locked or unavailable control, a dashed orange box for a missing document.
3. Pages must be condensed.
4. The logo, the Board name and all texts stay. Do not name another product in the code, the
   documents or the pull request.
5. The new look replaces the Harbor Fog palette (decisions 6 and 7), the wave bands of the portal
   and the console, and the orange focus ring (decision 8; new focus blue `#1d4fd7`, in Dark
   `#9dbcff`, white on orange and navy grounds). The High contrast theme does not change.
6. The admin console uses the same tokens, so it gets the new colours and controls. Its layout and
   its control sizes (48 px controls, 32 px utility bar) do not change.

## Scope

- `docs/design-system/tokens.json` and the generated `tokens.css`: new Light and Dark values, new
  tokens only where a role has none (for example the raised and inset shadows and the bright orange
  on navy). High contrast keeps its values, and it shows no gradient and no shadow.
- The recipes and the portal styles: buttons, text boxes, lists, radio buttons, checkboxes, choice
  cards, date of birth, OTP boxes, file upload, cards, badges, notices, tables, stepper, modal.
- The portal frame: navy header row with the display controls, orange menu bar with the current
  page as a white tab, orange-topped menu mode on a phone, compact navy footer, no wave band.
- The console frame: the same colours, no wave band.
- Sizes in the portal: fields and buttons 38 px on a desktop and at least 44 px on a phone. This
  replaces 32 px of the owner answer OQ2 of 2026-12-14. Header controls stay at least 28 px.
- `docs/design-system/OWNER-DECISIONS.md`: a new section with the 6 decisions above, which says
  which earlier decisions it replaces. Do not delete the earlier text. Update the design-system
  files, `packages/ui/README.md` and `docs/ux/README.md` where they describe the old look.

## Not in scope

- New page content and new page layouts: home page, dashboard, condensed profile, advertisement and
  application pages (R1-97). Behaviour, API, validation, migrations and i18n texts do not change.
- The application PDF, the admit card and e-mail texts.

## Points to take care of

- Tests pin the old look on purpose: `packages/ui/test/` (`tokens`, `contrast`, `header-waves`,
  `docs-r1-58` with SHA-256 values of the copied design files, `portal-scope`, `crop-frame`),
  `apps/ui-gallery/e2e/` (`components`, `portal-frame`, `contrast`, sizes, the console baseline),
  `apps/portal/e2e/` (wave height, field height), `apps/console/e2e/`. Change an assertion only
  where a decision above replaces it. List each changed test, old -> new, in the pull request.
  Do not make a contrast, reflow, target-size or axe test weaker.
- Contrast: text at least 4.5:1, control edges and focus ring at least 3:1, on each ground where
  they appear, in Light and Dark. Colour is never the only sign of a state.
- `prefers-reduced-motion` turns the press movement off. Forced colours still show each control.
- No inline `style` attribute (CSP), no third-party font or file, no new dependency.
- Check English and Bengali, text sizes, 320, 375, 768, 1024, 1366 px. The header must fit at
  1024 px and wider with the longest name; below that width use the menu mode.

## Process

- Follow `docs/process/delivery.md`: test-designer (TC-R1-96-nn), item-planner, TDD with a
  `test(red)` commit before each code commit, also for a changed assertion, then the full item gate
  (`.claude/workflows/item-gate.js`).
- Never push to `main`, never force-push, never merge the pull request. Merge `main` into the branch
  when it moves. Do not change `.github/workflows/ci.yml` or existing migrations.
- Open a draft pull request. Mark it ready only when all CI checks are green.
- The pull request shows screenshots, before and after, of home, log in, dashboard, profile (edit),
  advertisements, application step 1, documents and the console, in Light and Dark, and at 375 px.
  Only invented data. Put the open questions in the body, one per point, with options and a
  recommendation first.
