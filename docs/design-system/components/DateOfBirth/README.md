Three short number fields for a date the candidate already knows: date of birth, date of passing. Shows the age it computes.

## What you provide

- `legend`, optional `hint`, `required`, `error` — as in `TextField`.
- `ageOn` (date of birth only) — the cut-off date from the advertisement, to show "Your age on 1 January 2027: 23 years 4 months 18 days".

## Rules

- Day and month are `field-w-xs`, year `field-w-sm`, each `inputmode="numeric"` with `autocomplete="bday-day"` / `bday-month` / `bday-year`. The sub-labels Day, Month, Year are `small` in `ink-muted`.
- Never a calendar picker for a date of birth: typing 14 08 2003 is faster than paging back 23 years.
- The day has the calendar icon at its left side when `icon` is set (portal). It shows the type of the field; it does not open a calendar.
- A locked date (`readOnly`) has 3 dashed boxes and 1 lock, at the end of the year.
- The computed age is plain text under the fields, in `small`; if it falls outside the limit, show a `danger` error that names the limit: "You must be between 18 and 30 on 1 January 2027".
- One error for the whole date, placed under the three fields; mark only the wrong part with `aria-invalid`.
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
