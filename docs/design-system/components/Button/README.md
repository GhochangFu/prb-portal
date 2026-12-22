Four button styles: primary (one per screen), secondary, tertiary (a link-styled action) and danger.

## What you provide

- A label that is a verb and says what happens: "Save and continue", "Pay ₹170 fee", "Submit application", "Download admit card". The same action keeps the same words across the flow.
- `disabled` only when the action cannot run and a hint nearby says why. While a request runs, set `aria-busy="true"`, show the `rb-spinner` and change the label ("Submitting…").

## Rules

- Height `control-h` (48px; in the portal 38px on a desktop and 44px on a phone), `space-5` horizontal padding, `radius-control`, `body` at 700. Inside tables and cards use `rb-btn-sm` (`control-h-sm`).
- A button is raised. Primary: a gradient from `primary-hi` to `primary-lo` with a `primary-edge` border, `on-primary` text and `shadow-button-primary`; hover is darker (`primary` to `primary-hover`). Secondary: a gradient from `surface` to `surface-sunken` with a `line-strong` border, `ink` text and `shadow-button`; hover turns the border `primary-text`. Tertiary: underlined `primary-text`, flat. Danger: `danger` border and `danger-text` on a `danger-soft` gradient, for "Withdraw application" only.
- A pressed button goes down 2px and has `shadow-pressed`. With reduced motion it does not move.
- A disabled button is flat: `surface-sunken`, `ink-disabled` text and a dashed `line-strong` border.
- In a form, the primary action sits on the left of the action row; "Back" is a secondary button or tertiary link before it. "Save as draft" is tertiary.
- On phones, the action row's buttons go full width (`rb-btn-block`).
- Never disable a submit button to show that a form has errors: let the candidate press it and show the `ErrorSummary`.
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
