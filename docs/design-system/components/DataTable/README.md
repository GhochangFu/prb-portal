A plain table for lists the candidate scans: notices and corrigenda, payment history, application history.

## What you provide

- A `caption` that names the table ("Latest notices").
- Column headers in sentence case; rows of data; a link or small button per row where there is an action.

## Rules

- `rb-table-wrap` (`surface`, `border-card` `line`, `radius-card`, `shadow-sm`, scrolls sideways on phones) around `rb-table` (`small`).
- Header row on `surface-sunken`, 13px at 700 in `ink-muted`; cells `space-3` by `space-4`; 1px `line-soft` between rows. Rows have no hover state unless the whole row is a link.
- Dates as "5 Dec 2026"; amounts right-aligned with `tabular-nums`; identifiers in `rb-id`.
- A notice less than 7 days old carries "New" in `danger-text` 12/16 bold after its title, as a word, never a blinking GIF.
- PDFs are links whose text says the format and size: "Download (PDF, 240 KB)".
