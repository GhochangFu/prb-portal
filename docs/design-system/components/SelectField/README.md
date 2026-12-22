A native select for a list of eight or more fixed options: district, police station, board of education, year of passing.

## What you provide

- `label`, optional `hint`, `required`, `error` — as in `TextField`.
- The options, with a first option "Select district" (or the field's noun) that has an empty value.

## Rules

- Same size and border as `TextField`, but raised, so it looks different from a text box: a gradient from `surface` to `surface-sunken` with `shadow-raised`, and an arrow block at the right side (`primary-soft` with a `primary-line` edge and an arrow in `primary-text`). It has no field icon. Keep the native element: it works with every phone keyboard and screen reader.
- For seven or fewer options use `ChoiceGroup` radios instead; candidates should see every option without opening anything.
- Long lists (police stations, post offices) filter by the previous answer: choose district first, then police station.
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
