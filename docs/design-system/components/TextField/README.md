A single-line text input with its label, hint and error. The base of every field in the application form.

## What you provide

- `label` — sentence case, no colon: "Candidate's name", "Father's name", "Mobile number".
- `hint` (optional) — how to fill it, from the candidate's documents: "As written in your Madhyamik admit card".
- `required` — adds the `*` in `required-mark` (hidden from screen readers with `aria-hidden`) and the `required` attribute on the input, which is what a screen reader announces. Optional fields say "(optional)" in `ink-muted` instead.
- `width` — `rb-w-xs`, `rb-w-sm` or `rb-w-md` sized to the expected answer, never full width for a short answer.
- `error` — the message, set with `aria-invalid="true"` and `aria-describedby` on the input.

## Rules

- Order: label, hint, input, error. The error sits directly under the input it is about, so it is read with the field. The label is `label` (16/24 600) in `ink`; the hint is `small` in `ink-muted`; the input is `body` at `control-h` on the `field` ground, inset with `shadow-inset`, with a `border-card` `line-strong` border and `radius-control`.
- Input text is never smaller than 16px.
- Hover turns the border `primary-text`; focus turns it `focus-ring` and adds a `focus-width` `focus-ring` outline with no offset.
- `icon` (portal only): 1 icon in `ink-muted` at the left side shows the type of the content, for example a person, a telephone, an envelope, a key or a calendar. A box with no clear type has none.
- `success`: a check mark in the box, a `success-text` border and a line of text under the box. Use it only for a value that the server or a field rule confirmed.
- `showPassword`: a button "Show password" / "Hide password" at the right side. The password is hidden at the start and again at the submit.
- An error turns the input's border `danger` at `border-control` (the padding is 1px less, so nothing shifts), fills it with `danger-soft` and puts the message, with the alert icon, in bold `danger-text` directly under the input, starting with what to do. No side bar on the field: "Enter your mobile number as 10 digits".
- Read-only values carried in from the profile use `readonly`: `surface-sunken`, a dashed `line-strong` border, a lock at the right side, and a hint "From your profile. <a>Edit profile</a>".
- Use `rb-input-group` for a fixed prefix or suffix: "+91" before a mobile number, "cm" after height.
- Set `autocomplete`, `inputmode` and `spellcheck="false"` where they apply: `tel` and `inputmode="numeric"` for mobile, `email` for e-mail, `postal-code` for PIN.
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
