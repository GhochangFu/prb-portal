The six steps of an application, joined by a Kantha running stitch that is sewn in `stitch` up to the current step. It is the system's signature.

## What you provide

- The steps, in order: Personal details, Address, Qualification, Photo and signature, Review and declare, Pay fee.
- `current` — the step on screen. Earlier steps are `done` and link back; later steps are `upcoming` and are not links.

## Rules

- Markers are 32px circles. Done: `success-soft` with a `success` border and a `success-text` tick. Current: the orange gradient (`primary-hi` to `primary-lo`) with the number in `on-primary`, ringed by a 3px `marigold` thread with a 3px `surface` gap. Upcoming: `surface` with a `line-strong` border and the number in `ink-muted`.
- Connectors: up to and including the current step, a `stitch-weight` running stitch in `stitch` (`stitch-dash` on, `stitch-gap` off). After it, a 1px dotted `stitch-pending` thread. Never a solid bar or a percentage.
- Labels are `small` under each marker; the current one is `ink` at 600.
- Mark the list `aria-label="Application steps"`, the current item `aria-current="step"`, and prefix done labels with hidden "Completed: ".
- Below 560px labels hide and the compact line shows: "Step 3 of 6" with the step name in `body-strong`.
- A candidate may go back to any done step. Moving forward past a step with errors is not allowed: show the `ErrorSummary`.
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
