A single-line text input with its label, hint and error. The base of every field in the application form.

## What you provide

- `label` — sentence case, no colon: "Candidate's name", "Father's name", "Mobile number".
- `hint` (optional) — how to fill it, from the candidate's documents: "As written in your Madhyamik admit card".
- `required` — adds the `*` in `required-mark` (hidden from screen readers with `aria-hidden`) and the `required` attribute on the input, which is what a screen reader announces. Optional fields say "(optional)" in `ink-muted` instead.
- `width` — `rb-w-xs`, `rb-w-sm` or `rb-w-md` sized to the expected answer, never full width for a short answer.
- `error` — the message, set with `aria-invalid="true"` and `aria-describedby` on the input.

## Rules

- Order: label, hint, input, error. The error sits directly under the input it is about, so it is read with the field. The label is `label` (16/24 600) in `ink`; the hint is `small` in `ink-muted`; the input is `body` at `control-h` with a `border-control` `line-strong` border and `radius-base`.
- Input text is never smaller than 16px.
- Hover darkens the border to `ink`; focus adds a `focus-width` `focus-ring` outline with no offset.
- An error turns the input's border `danger` (same width, so nothing shifts) and puts the message, with the alert icon, in bold `danger-text` directly under the input, starting with what to do. No side bar on the field: "Enter your mobile number as 10 digits".
- Read-only values carried in from the profile use `readonly` on `surface-sunken` with a hint "From your profile. <a>Edit profile</a>".
- Use `rb-input-group` for a fixed prefix or suffix: "+91" before a mobile number, "cm" after height.
- Set `autocomplete`, `inputmode` and `spellcheck="false"` where they apply: `tel` and `inputmode="numeric"` for mobile, `email` for e-mail, `postal-code` for PIN.
