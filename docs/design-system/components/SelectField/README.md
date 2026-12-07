A native select for a list of eight or more fixed options: district, police station, board of education, year of passing.

## What you provide

- `label`, optional `hint`, `required`, `error` — as in `TextField`.
- The options, with a first option "Select district" (or the field's noun) that has an empty value.

## Rules

- Same box as `TextField` (`control-h`, `line-strong` border, `radius-base`), with a drawn chevron. Keep the native element: it works with every phone keyboard and screen reader.
- For seven or fewer options use `ChoiceGroup` radios instead; candidates should see every option without opening anything.
- Long lists (police stations, post offices) filter by the previous answer: choose district first, then police station.
