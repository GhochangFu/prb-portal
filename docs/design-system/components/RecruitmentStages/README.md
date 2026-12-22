The vertical timeline of the recruitment process for one application, from submission to the final merit list, with the candidate's result at each stage.

## What you provide

- The stages of this advertisement, in order. For Constable: Application, Preliminary written test, Physical Measurement Test (PMT) and Physical Efficiency Test (PET), Final written test, Interview, Medical examination and verification, Final merit list.
- For each stage: `state` (`done`, `current`, `upcoming`, `failed`), the date and place or result line, and an optional `StatusBadge`.

## Rules

- 24px dots on a vertical thread. Done stages are joined by a `stitch-weight` running stitch in `stitch`; the rest by a 1px dotted `stitch-pending` thread — the same language as `ApplicationStepper`.
- Done: `success-soft` dot, `success` border, `success-text` tick. Current: the orange gradient (`primary-hi` to `primary-lo`), `marigold` ring. Failed: `danger` dot with a cross, and the stages after it are not shown.
- Titles are `body-strong`; upcoming titles are `body` in `ink-muted`. Meta lines are `small`: dates as "12 Feb 2027, 6:00 am, Barrackpore Police Lines", results as "Qualified with 47.5 of 85 marks".
- Expand acronyms the first time on a page: "Physical Measurement Test (PMT)".
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
