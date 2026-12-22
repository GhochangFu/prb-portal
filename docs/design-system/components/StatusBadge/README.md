The fixed vocabulary of application statuses, each a word with a dot. Used in `ApplicationCard`, tables and the review page.

## What you provide

- `status` — one of the values below. The words are fixed; do not invent new ones per page.

| status | tone | means |
| --- | --- | --- |
| Draft | neutral | Started, not submitted |
| Payment pending | warning | Submitted form, fee not received |
| Submitted | info | Fee received, waiting for scrutiny |
| Under scrutiny | info | The Board is checking documents |
| Admit card issued | brand | An admit card is ready to download |
| Qualified | success | Passed a stage; the next one is coming |
| Not qualified | danger | Did not pass a stage; the application ends |
| Absent | neutral | Did not appear for a test or event |
| Selected | success | On the final merit list |
| Withdrawn | neutral | Withdrawn by the candidate |
| Rejected | danger | Cancelled by the Board, with a reason |

## Rules

- `rb-badge`: 1px by 10px, `radius-full`, `border-card`, `small` at 700. No dot before the word: the word and the tinted chip carry the state. Each tone uses its `-soft` ground, `-line` border and `-text` colour; `brand` uses `primary-soft` for the ground and `primary-text` for the border and the text.
- The word always carries the meaning; colour only repeats it. Never a coloured dot, alone or before the word.
- For a stage result, name the stage in the sentence near it: "Qualified in PMT", not a badge that says "Qualified in PMT".
