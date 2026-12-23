# Screenshots of R1-107 (master data in the console)

Taken on 2026-12-23 at device pixel ratio 1, for the body of the R1-107 pull request. They show the
live console on the e2e stack with synthetic rows, a synthetic super admin and synthetic profiles.

The spec `apps/console/e2e/admin/master-shots.spec.ts` runs only when the environment variable
`R1_107_SCREENS` is set. It is not a pixel baseline:

```bash
pnpm turbo run build --filter=console
R1_107_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  pnpm --filter console test:e2e --project=admin e2e/admin/master-shots.spec.ts
```

Each page has 4 files: `<name>-light-1366.png`, `<name>-dark-1366.png`, `<name>-light-375.png` and
`<name>-dark-375.png` (the theme and the width in px).

| Name            | Page                                                                 |
| --------------- | -------------------------------------------------------------------- |
| `list`          | The police stations with the search text `tp`                        |
| `row`           | The police station TP111, with its use and the change forms          |
| `add-errors`    | "Add a police station" after a send with no values                   |
| `make-inactive` | "Make inactive" of the subdivision TS11, which 2 drive versions name |
