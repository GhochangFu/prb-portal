Radios and checkboxes in a `fieldset` with a `legend`: gender, category, yes/no questions, quota claims, the declaration tick.

## What you provide

- `legend` — the question, as a question when it is one: "Do you belong to any reserved category?"
- The options, each with a short label and, where the rule needs it, a one-line `small` explanation.
- `type` — `radio` for one answer, `checkbox` for any number.
- `layout` — `inline` for two or three short options (Yes / No), stacked otherwise; `card` (`rb-choice-card`) when options carry explanations.

## Rules

- Each choice is a full-row button: a `line-strong` border, `radius-control` and `shadow-raised`. In it, the box is `choice-size` (24px), inset, with a `border-control` `line-strong` border; radios are `radius-full`, checkboxes `radius-sm`. Checked fills with the orange gradient (`primary-hi` to `primary-lo`) and an `on-primary` tick (checkbox) or dot (radio).
- The whole row is clickable. A checked row has a `primary-text` border on `primary-soft`; a disabled row is flat with a dashed border.
- Categories follow the Board's list in its order: General (Unreserved), SC, ST, OBC-A, OBC-B, EWS. A category that needs a certificate opens the certificate fields right under it.
- Never pre-select a category, gender or quota.
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
