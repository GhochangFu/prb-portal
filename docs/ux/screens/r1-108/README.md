# Screenshots of R1-108 (configuration drafts in the console, pull requests 1 and 2)

Taken on 2026-12-25 at device pixel ratio 1, for the bodies of the R1-108 pull requests. They show the
live console on the e2e stack with synthetic drives, synthetic staff and synthetic drafts.

The spec `apps/console/e2e/admin/draft-shots.spec.ts` runs only when the environment variable
`R1_108_SCREENS` is set. It is not a pixel baseline:

```bash
pnpm turbo run build --filter=console
R1_108_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  pnpm --filter console test:e2e --project=admin e2e/admin/draft-shots.spec.ts
```

Each page has 4 files: `<name>-light-1366.png`, `<name>-dark-1366.png`, `<name>-light-375.png` and
`<name>-dark-375.png` (the theme and the width in px).

| Name                    | Page                                                                        |
| ----------------------- | --------------------------------------------------------------------------- |
| `list`                  | The open drafts                                                             |
| `start`                 | "Start a draft" from version 1 of `kp_cons_2024`                            |
| `editor`                | The draft of `kp_si_2027` with its 5 forms, for a super admin               |
| `editor-errors`         | The draft of `kp_cons_2027` after a check with 2 errors in 3 posts          |
| `check`                 | The check of `kp_si_2027`: no error, and test candidates with new results   |
| `other-parts`           | The parts that a technical person must change                               |
| `discard`               | "Discard this draft" after a send with no reason                            |
| `refused`               | The plain page of a save with 2 amounts that are not numbers                |
| `conflict`              | The plain page of a save after another person changed the draft             |
| `read-only`             | The draft of `kp_si_2027` for a PRB admin                                   |
| `seat-list`             | The page of the menu item "Seat matrix"                                     |
| `seat-matrix`           | The seat matrix of `kp_si_2027`: 6 kinds and 2 posts                        |
| `seat-matrix-errors`    | 6 folded posts after a check with 3 errors, and an empty row for a new kind |
| `seat-matrix-read-only` | The seat matrix of `kp_si_2027` for a PRB admin                             |
| `results`               | The changed results after a new fee: 4 of the 150 are not accepted yet      |
| `send`                  | The send of a draft when the drive has no database                          |
| `send-code`             | The plain page of a send with an old code                                   |
| `send-waits`            | A draft that waits for the record                                           |
| `send-refused`          | A draft that the recorder refused, open again                               |
| `version-changed-draft` | A prepared version when each super admin prepared it or changed its draft   |
| `version-old-source`    | A recorded version 4 that comes from version 1                              |

`refused`, `conflict` and `send-code` are plain pages of a route handler: they have no console frame, no style and
no theme. Their Light and Dark pictures look the same.

The 2 pictures of a version end above its test candidates.
