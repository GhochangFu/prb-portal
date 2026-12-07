One of the candidate's own applications on the dashboard: where it stands and the single next thing to do.

## What you provide

- Post and application number (or "Not submitted yet" for a draft).
- `status` — one `StatusBadge` from the status vocabulary.
- `next` — the next action or event, with its date: "Pay the fee by 15 January 2027", "Download your admit card for PMT & PET on 12 February 2027".
- The one action that matches `next`.

## Rules

- `rb-card` with the title `h3`, the application number in `rb-id`, the badge top right.
- The next step sits in an `rb-next` box (`primary-soft`, `radius-base`): what to do in `body-strong`, the date or place in `small` `ink-muted`.
- One primary button, labelled with the action ("Pay ₹170 fee", "Download admit card"). "View application" is a tertiary link.
- A finished application ("Not qualified", "Selected", "Withdrawn") has no primary button.
