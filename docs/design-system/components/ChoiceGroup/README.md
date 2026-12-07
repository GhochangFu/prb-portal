Radios and checkboxes in a `fieldset` with a `legend`: gender, category, yes/no questions, quota claims, the declaration tick.

## What you provide

- `legend` — the question, as a question when it is one: "Do you belong to any reserved category?"
- The options, each with a short label and, where the rule needs it, a one-line `small` explanation.
- `type` — `radio` for one answer, `checkbox` for any number.
- `layout` — `inline` for two or three short options (Yes / No), stacked otherwise; `card` (`rb-choice-card`) when options carry explanations.

## Rules

- Boxes are `choice-size` (24px) with a `border-control` `line-strong` border; radios are `radius-full`, checkboxes `radius-sm`. Checked fills `primary` with an `on-primary` tick (checkbox) or a `primary` dot (radio).
- The whole label is clickable; cards highlight with a `primary` border on `primary-soft` when checked.
- Categories follow the Board's list in its order: General (Unreserved), SC, ST, OBC-A, OBC-B, EWS. A category that needs a certificate opens the certificate fields right under it.
- Never pre-select a category, gender or quota.
