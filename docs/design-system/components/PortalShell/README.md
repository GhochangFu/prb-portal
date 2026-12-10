The frame of every candidate page: the GIGW utility bar, the Board header, the main navigation, the page body on `canvas` and the footer with the helpline.

## What you provide

- The signed-in candidate's name and registration number for the header (omit both before sign-in and show "Sign in" and "Register" instead).
- The current page, marked `aria-current="page"` on its nav link.
- The page itself inside `main.rb-page`, starting with a `PageHeader` (or a breadcrumb, then `PageHeader`).

## Rules

- The utility bar is `brand-deep` at `utility-bar-h`. In order: "Skip to main content" (first focusable element on the page), then three groups (`rb-utility-set`, each `role="group"` with an `aria-label`) separated by a 1px drawn rule, never a typed "|": text size `A-` `A` `A+`, contrast `Standard` / `High contrast`, and the language switch English, বাংলা, हिन्दी. Each pressed option carries `aria-pressed="true"`. Focus on this bar uses `focus-ring-inverse`.
- The header is `surface` at `header-h`: the WBPRB logo (`assets/Logos/wbprb-logo.png`) at 48px high in an `rb-logo-plate`, then the name in English (`rb-brand-name`, 20/24 800) over the name in বাংলা (`rb-brand-name-bn`, `font-bn`). The logo and name together are one link to the home page; the logo's `alt` is empty because the name beside it is the link text. Under the logo row sits the Harbor Fog wave band (4 layered waves, 46px, full width; decoration only), which ends the header in place of a bottom border. High contrast has a plain header with a `line` border.
- The navigation is a row of text links on `surface`; the active one takes `primary-text` and a `stitch-weight` underline in `marigold`. Candidate nav: Dashboard, Advertisements, My applications, Admit cards, Results, Profile.
- The body sits in `rb-page` (`container-max`, `space-8` by `space-6`). The application form narrows itself to `form-max`.
- The footer is `brand-deep`: the Board's address and phone numbers as the Board publishes them (never placeholder numbers), Important links, Policies (Website policy, Privacy, Accessibility statement, Help). The base line carries the last-updated date and "Content owned by West Bengal Police Recruitment Board".
- Below 720px the footer stacks, the candidate's name and registration number hide from the header (Sign out stays), and the Board's name drops to 17/22; the nav scrolls sideways, it never wraps into two rows.
