An inline message box: information, success, warning, error, and the deadline notice.

## What you provide

- `tone` — `info`, `success`, `warning`, `danger` or `deadline`.
- `title` (optional, one line) and the message: what happened and what to do.

## Rules

- `rb-notice`: a 20px icon, then the text; `space-4` padding, `border-card` in the tone's `-line`, the tone's `-soft` ground, text in `ink`, icon (and title for `deadline`) in the tone's `-text`.
- `deadline` uses `marigold-soft`, a `marigold` border and `marigold-text`, for "Last date for fee payment: 15 January 2027" and nothing else.
- A notice that appears after an action carries `role="status"` (or `role="alert"` for `danger`).
- Errors about fields go in the `ErrorSummary` and on the fields, not in a notice.
- Never stack more than two notices; the most urgent goes first.
