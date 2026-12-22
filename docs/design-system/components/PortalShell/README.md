The frame of every candidate page: the GIGW utility bar, the Board header, the main navigation, the page body on `canvas` and the footer with the helpline.

## What you provide

- The signed-in candidate's name and registration number for the header (omit both before sign-in and show "Sign in" and "Register" instead).
- The current page, marked `aria-current="page"` on its nav link.
- The page itself inside `main.rb-page`, starting with a `PageHeader` (or a breadcrumb, then `PageHeader`).

## Rules

- The utility bar is `brand-deep` at `utility-bar-h`. In order: "Skip to main content" (first focusable element on the page), then three groups (`rb-utility-set`, each `role="group"` with an `aria-label`) separated by a 1px drawn rule, never a typed "|": text size `A-` `A` `A+`, contrast `Standard` / `High contrast`, and the language switch English, বাংলা, हिन्दी. Each pressed option carries `aria-pressed="true"`. Focus on this bar uses `focus-ring-inverse`.
- The portal header has 2 rows (owner decision O5 of 2026-12-22). The first is `brand-deep` (navy), 56 px: the WBPRB logo (`assets/Logos/wbprb-logo.png`) in an `rb-logo-plate`, the name in English (`rb-brand-name`) over the name in বাংলা (`rb-brand-name-bn`, `font-bn`), the display controls and the account part. The logo and name together are one link to the home page; the logo's `alt` is empty because the name beside it is the link text. The second is the orange menu bar, 38 px. There is no wave and no other decoration. The console keeps the utility bar and a `surface` header with a 4 px `primary` line at its bottom edge. High contrast has a plain header with a `line` border.
- The navigation is the orange menu bar (`primary`) with `on-primary` links; the current page is a light tab. Focus on the navy row and on the orange bar uses `focus-ring-inverse`. High contrast keeps the `marigold` underline. Candidate nav: Dashboard, Advertisements, My applications, Admit cards, Results, Profile.
- The body sits in `rb-page` (`container-max`, `space-8` by `space-6`). The application form narrows itself to `form-max`.
- The footer is `brand-deep`: the Board's address and phone numbers as the Board publishes them (never placeholder numbers), Important links, Policies (Website policy, Privacy, Accessibility statement, Help). The base line carries the last-updated date and "Content owned by West Bengal Police Recruitment Board".
- Below 720px the footer stacks, the candidate's name and registration number hide from the header (Sign out stays), and the Board's name drops to 17/22; the nav scrolls sideways, it never wraps into two rows.
