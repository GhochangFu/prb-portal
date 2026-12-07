Four button styles: primary (one per screen), secondary, tertiary (a link-styled action) and danger.

## What you provide

- A label that is a verb and says what happens: "Save and continue", "Pay ₹170 fee", "Submit application", "Download admit card". The same action keeps the same words across the flow.
- `disabled` only when the action cannot run and a hint nearby says why. While a request runs, set `aria-busy="true"`, show the `rb-spinner` and change the label ("Submitting…").

## Rules

- Height `control-h` (48px), `space-5` horizontal padding, `radius-base`, `body-strong`. Inside tables and cards use `rb-btn-sm` (`control-h-sm`).
- Primary: `primary` fill, `on-primary` text, hover `primary-hover`. Secondary: `surface` with a `border-control` `primary` border, hover `primary-soft`. Tertiary: underlined `primary-text`. Danger: `danger` border and `danger-text`, for "Withdraw application" only.
- In a form, the primary action sits on the left of the action row; "Back" is a secondary button or tertiary link before it. "Save as draft" is tertiary.
- On phones, the action row's buttons go full width (`rb-btn-block`).
- Never disable a submit button to show that a form has errors: let the candidate press it and show the `ErrorSummary`.
