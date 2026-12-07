The confirmation page and printable slip after the fee is paid: the application number, a summary, the Kantha seal, and what happens next.

## What you provide

- The application number, post, advertisement number, candidate's name, date of birth, category, fee paid with transaction ID and date.
- The next stage and when the admit card will be available.
- "Download acknowledgement (PDF)" and "Print" actions.

## Rules

- The slip opens with the Board's logo at 40px (`rb-logo-sm` in an `rb-logo-plate`) and its name and address, over a `line-soft` rule: it is printed and carried to test venues.

- `surface` card, `radius-lg`, `space-8` padding, framed by a running stitch inset `space-2` from the edge (`stitch-weight` dashed `stitch`). This is the only page where the stitch goes all the way round: the application is sewn shut.
- The seal: a 120px circle on `primary-soft`, an outer running stitch in `stitch`, an inner 3px `marigold` ring, "Submitted" in `primary-text` (sentence case, 15px bold) and the date in `font-mono`. It is a mark of this portal, not the Board's official seal; never add an emblem to it.
- The application number is `id-lg` with the label "Application number" in `small` above it, and a "Copy" tertiary button beside it on screen.
- Facts in a two-column `dl`. Under it, the next stage as a plain block (`rb-ack-next`: an `h2` and one sentence over a `line-soft` rule). No notice boxes inside the slip: one containment layer.
- In print: no shell, no buttons (`rb-no-print`), the stitch frame stays.
