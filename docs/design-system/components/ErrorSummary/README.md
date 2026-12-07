The box that opens a form section after a failed "Save and continue", listing every problem as a link to its field.

## What you provide

- The list of errors, each the same words as the field's own message, each linking to `#<field-id>`.

## Rules

- Put it at the top of the section, above the stepper's section head; move focus to it (`tabindex="-1"`, `role="alert"` on first show) so screen readers announce it.
- `surface` with a `border-control` `danger` border and `radius-base`; the heading "There is a problem" (or "There are 3 problems") in `danger-text` 20/28 700; links in `danger-text`, bold.
- Also prefix the page `<title>` with "Error: ".
- Never clear what the candidate typed because one field failed.
