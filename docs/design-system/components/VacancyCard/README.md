One open advertisement on the Advertisements page and the dashboard: the post, the key facts and the last date, with the apply action.

## What you provide

- `post` — the advertisement title: "Recruitment of Constables in West Bengal Police, 2026".
- `advt` — the advertisement number and publication date, as `rb-card-meta` directly under the title (never above it).
- `facts` — three to six: vacancies, qualification, age limit, fee, height (for police posts). Use the advertisement's own figures.
- `lastDate` — the closing date and time for the deadline strip.
- `status` (optional) — a `StatusBadge` if the candidate already has an application for it ("Draft", "Submitted").

## Rules

- `rb-card`: `surface`, `border-card` `line`, `radius-card`, `shadow-sm`. Title `h3`; facts in a three-column `dl` (two below 560px) with labels in `small` `ink-muted` and values in `body-strong`.
- The deadline strip is `marigold-soft` with `marigold-text`, a clock icon and the exact date and time: "Last date: 15 January 2027, 11:59 pm". Within 3 days of closing, add "3 days left".
- Footer: "Read advertisement (PDF)" tertiary and "Apply now" primary. If an application exists, the primary becomes "Continue application" or "View application".
- Cards sit in a grid of `minmax(320px, 1fr)` with `space-6` gaps. Do not vary card sizes to create a pattern; order by last date.
