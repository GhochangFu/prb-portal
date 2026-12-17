# Design system: source and owner decisions

This folder is a copy of the design system "WBPRB Candidate Portal". The source is a claude.ai
Design System artifact that is private to the owner
(<https://claude.ai/artifact/9Xgr6SrZPPM6pX6tGMofAW>), version `1796646482-d308`, copied on
2026-12-07. The files are not changed (except 1 note in `Accessibility.md`, owner answer OQ2 of
2026-12-14). The copy is here so that cloud sessions can read it.

Roadmap item R1-38 uses this design system for the UI and the UX of the candidate portal.

## Owner decisions that override the design system (2026-12-07)

Where the design system and the design document
(`docs/superpowers/specs/2026-12-05-prb-portal-design.md`) do not agree, the owner decided as
follows. These decisions win over the text of `README.md`, `Application-form.md` and
`Accessibility.md` in this folder.

1. **E-mail at registration is required.** Registration verifies the mobile number and the e-mail
   address, each with an OTP (design §7, roadmap R1-06). The text "e-mail (optional)" does not
   apply.
2. **The languages are English and Bengali.** Release 1 has no Hindi. Do not build the Hindi
   option of the language switch, `body-hi` or the Devanagari font. Hindi can come in a later
   release.
3. **There is no "Withdraw application".** The design has no withdraw and no delete of an
   application. After submission, the application is locked. Do not build the withdraw modal.
4. **The fonts are hosted with the apps.** Do not load fonts from Google Fonts or any other
   third party. Ship the font files (Public Sans, Noto Sans Bengali, JetBrains Mono) with the
   portal and the console, with their licenses.
5. **The admin console uses the same tokens.** The design system covers the candidate portal
   only. R1-38 makes the layout of the admin console from the same tokens and components.

## Owner decisions of 2026-12-10: the Harbor Fog palette (PR #55)

The owner chose the Harbor Fog palette (Ink `#1f2d3a`, Primary `#3f6c8c`, Secondary `#9db7c4`,
Accent `#e0a458`, Paper `#f3f1ec`). PR #55 changes `tokens.json`, `README.md`,
`components/bundle.css` and the Cover preview in this folder for it. The High contrast theme is
not changed.

6. **Dark `primary` is `#8fbcd8`.** It is Secondary with a little more colour: with `#9db7c4`
   the filled button looked disabled on the dark surface. `primary-hover` and `primary-text` in
   Dark are `#a9cce2`.
7. **The portal header has the Harbor Fog wave band.** 4 layered waves (Accent, Secondary,
   Primary, Ink), 46px high, under the logo row, in Light and Dark and at phone width. The header
   has no bottom border. High contrast has a plain header. The underline of the current nav link
   is `marigold`; its text stays `primary-text`.
8. **The focus ring stays `#b35c00`** (Light; `#ffb547` in Dark). `marigold`, the focus ring and
   `warning` are close ambers in Light. The owner keeps them; this point is closed.

## Owner decisions of 2026-12-12: candidate UI revamp

Source: `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` §5. This section records
owner decisions D1 and D2 of 2026-12-12. They apply to the candidate portal. The admin console
keeps its header and its sizes.

- **D1. Layout A ("Workspace") for all candidate screens, application form first.** It replaces
  the rule "One column, at `form-max`" of `Application-form.md`, and the same rule in `README.md`
  and `components/FormSection/README.md`, for the screens that use the layout-A components
  (roadmap items R1-58, R1-59, R1-62).
- **D2. The portal header is 1 bar of 56 px with a Harbor Fog wave band of 16 px under it.** The
  header is about 72 px high. This replaces the 46 px height of decision 7 for the portal. The rest
  of decision 7 stays: 4 layered waves (Accent, Secondary, Primary, Ink), no bottom border, a plain
  header in High contrast, the `marigold` underline of the current nav link. The console keeps the
  46 px band.

Note (not a new owner decision): layout A uses the density sizes of the approved design §6.3.
Inside the layout-A components, an input or a select is 32 px high on a desktop and 44 px on a
phone. For these components this replaces "48px for form controls" of `Accessibility.md`. Touch
targets on a phone stay at least 44 × 44 px; click targets on a desktop stay at least 24 × 24 px.

The copied files of this folder are not changed, except the note in `Accessibility.md` of the
next section.

## Owner answer of 2026-12-14: portal sizes (PR #73, OQ2)

The owner answered question OQ2 of PR #73 on 2026-12-14: the portal follows the sizes of the
approved design §6.3. In the candidate portal:

- an input or a select inside the layout-A components is 32 px high on a desktop;
- the controls of the header bar (text size, theme, language) are at least 28 × 28 px; the WCAG 2.2
  minimum (2.5.8) is 24 × 24 px;
- a touch target on a phone is at least 44 × 44 px.

This replaces "48px for form controls" of `Accessibility.md` for the portal, and `Accessibility.md`
has a note that says so. The console keeps 48 px controls and 32 px utility-bar controls.

## Notes of R1-62 (2026-12-16, not owner decisions)

These notes record lead decisions of the R1-62 pull request. They are not owner approvals; the
pull request lists them as open questions.

- The Advertisements list, the account screens and the new dashboard frame (`/dashboard`) use
  layout A. The profile screen does not change yet: it moves to layout A in a follow-up item after
  R1-61.
- The drive cards of the Advertisements list are compact cards (`rb-compact`) in 2 columns from
  768 px and 1 column below. Each card has 1 overall eligibility badge with an icon (the badge
  classes of `recipes.css`; no new colour) and the rule rows under it.
- Each account screen is 1 card of `30rem` (480 px at size 100) in a centred column. The account
  card is **not** compact: its controls keep 48 px (R1-44 TC-R1-44-82). Only its padding uses the
  density table of revamp §6.3. This is an exception to the 32 px note above.

## Not in this copy

- `assets/Logos/wbprb-logo.png`: the artifact does not serve the image file. The logo README says
  that it is the file published at `prb.wb.gov.in/assets/images/logo.png`. R1-38 gets the logo
  from the owner or the Board, and adds it here.

## Tool checks

Prettier and Semgrep leave out this folder (`.prettierignore`, `.semgrepignore`), because the
files are a copy and the previews link to Google Fonts. The product code must not copy those
links (decision 4).
