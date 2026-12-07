The title block that opens every page: an optional breadcrumb, one `h1`, an optional reference line and lead, and the page's actions.

## What you provide

- `title` — one per page, in sentence case: "Apply for Constable", "My applications".
- `meta` (optional) — the advertisement this page belongs to, e.g. "Advt. no. WBPRB/CON/2026/01", directly under the title in `small` `ink-muted`. Never put a label above the title: the title speaks first.
- `lead` (optional) — one sentence that says what to do here, at `body-lg` in `ink-muted`, held to `measure`.
- `actions` (optional) — at most one primary button and one secondary.

## Rules

- A breadcrumb sits above the title on every page deeper than the dashboard: an `ol.rb-breadcrumb` inside `nav aria-label="Breadcrumb"`, the last item marked `aria-current="page"`.
- The header closes with a 1px `line` rule and `space-8` before the content.
