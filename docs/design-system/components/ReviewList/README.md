The read-only summary on "Review and declare": every answer grouped by form section, each group with a "Change" link back to its step.

## What you provide

- The section title and a link to that step.
- The answers as label/value pairs, in the same order and words as the form.
- Uploaded photo and signature as small previews in the last group.

## Rules

- One `rb-review` card per section: `surface`, `border-card` `line`, `radius-card`, `shadow-sm`. Head row on `surface-sunken` with the `h2` (20/28 600) and a tertiary "Change" link whose accessible name includes the section ("Change personal details").
- Rows are a `dl`: label in `small` `ink-muted`, value in `body-strong`. 1px `line-soft` between rows. Below 600px the label sits above the value.
- Show values exactly as they will print on the admit card: capitals for names, dates as 14 August 2003.
- Identifiers (application number) use `rb-id`.
