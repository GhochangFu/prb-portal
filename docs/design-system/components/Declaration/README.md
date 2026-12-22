The candidate's declaration before final submission: the numbered statements from the advertisement, one checkbox, and the submit button.

## What you provide

- The declaration statements exactly as the Board words them, as an ordered list.
- The checkbox label: "I have read the statements above and declare that they are true".
- The submit action and, if the Board requires it, the `OtpInput` sent to the registered mobile.

## Rules

- A `surface` panel with a `border-control` `primary-text` border and `radius-card`, so it stands apart from the review cards above it.
- Statements are `body`, held to `measure`, numbered because their order is the Board's.
- The checkbox is not pre-ticked. If the candidate submits without it, show an error on the checkbox, not a disabled button.
- After submission the application can no longer be edited: say so before the button in an `rb-inline-warning` line (warning icon, bold `warning-text`), never a notice box inside the panel.
