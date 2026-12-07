Six one-digit boxes for the one-time password sent to the candidate's mobile at registration, sign-in and final submission.

## What you provide

- The masked mobile number it was sent to: "Sent to +91 98XXXXX210".
- The resend timer and the resend action.
- `error` — "The code is wrong. Check the SMS and try again" or "This code has expired. Get a new code".

## Rules

- Six boxes, 48 × 56, `font-mono` 24px, `border-control` `line-strong`, gap `space-2`. Add `autocomplete="one-time-code"` and `inputmode="numeric"` on the first box and `inputmode="numeric"` on all six; typing moves focus forward, Backspace moves back, paste fills all six.
- Group the boxes in a `fieldset` whose `legend` is "Enter the 6-digit code", and give each box an `aria-label` "Digit 1 of 6".
- The resend link stays visible but disabled with its countdown ("Get a new code in 0:42"), then becomes a tertiary button.
