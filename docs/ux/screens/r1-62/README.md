# Screenshots of R1-62 (other candidate screens in layout A) and R1-67 (Category on the start page)

Taken on 2026-12-16 at device pixel ratio 2, for the body of the R1-62 pull request. They show the
live portal on the e2e stack with synthetic accounts (the accounts of the e2e world; no real
person). The clock of the drives is `T1` (10 March 2024). `P1` is a complete profile of category
`UR` (General); `P2` is a profile that cannot apply to the drives of `T1`. The page "My
applications" shows the 3 seeded rows of the R1-23 tests.

The spec `apps/portal/e2e/profile/screens/screens-shots.spec.ts` opens each page in a normal run.
It writes the files only when the environment variable `R1_62_SCREENS` is `1`:

```bash
pnpm turbo run build --filter=portal
cd apps/portal
R1_62_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --project=profile e2e/profile/screens/screens-shots.spec.ts
```

After the capture, the files were reduced to 256 colours (Pillow, median cut, no dither) to keep
them small.

Retaken on 2026-12-17: the 2 Admit cards files (the minimal page of owner answer OQ3 (b) of
2026-12-17; before: the not-found page in the frame, L2) and the 6 `drives-*` files (the drive card
has no empty band under the rule rows, TC-R1-62-47). The other files are from 2026-12-16.

| File                               | Page                                                  | Width   | Theme         | Language |
| ---------------------------------- | ----------------------------------------------------- | ------- | ------------- | -------- |
| `drives-light-desktop.png`         | Advertisements `/drives` (P1)                         | 1280 px | Standard      | English  |
| `drives-light-phone.png`           | Advertisements `/drives` (P1)                         | 390 px  | Standard      | English  |
| `drives-dark-desktop.png`          | Advertisements `/drives` (P1)                         | 1280 px | Dark          | English  |
| `drives-contrast-desktop.png`      | Advertisements `/drives` (P1)                         | 1280 px | High contrast | English  |
| `drives-cannot-light-desktop.png`  | Advertisements `/drives` (P2, cannot apply)           | 1280 px | Standard      | English  |
| `drives-bn-light-desktop.png`      | Advertisements `/bn/drives` (P1)                      | 1280 px | Standard      | Bengali  |
| `dashboard-light-desktop.png`      | Dashboard `/dashboard`                                | 1280 px | Standard      | English  |
| `dashboard-light-phone.png`        | Dashboard `/dashboard`                                | 390 px  | Standard      | English  |
| `dashboard-bn-light-phone.png`     | Dashboard `/bn/dashboard`                             | 390 px  | Standard      | Bengali  |
| `log-in-light-desktop.png`         | Log in `/log-in` (no session)                         | 1280 px | Standard      | English  |
| `log-in-light-phone.png`           | Log in `/log-in` (no session)                         | 390 px  | Standard      | English  |
| `sign-up-light-desktop.png`        | Sign up `/sign-up`, step 1 (no session)               | 1280 px | Standard      | English  |
| `sign-up-light-phone.png`          | Sign up `/sign-up`, step 1 (no session)               | 390 px  | Standard      | English  |
| `reset-light-desktop.png`          | Reset password `/reset-password` (no session)         | 1280 px | Standard      | English  |
| `log-out-light-desktop.png`        | Log out `/log-out` (P1)                               | 1280 px | Standard      | English  |
| `sign-up-done-light-desktop.png`   | Sign-up done `/sign-up/done` (P1)                     | 1280 px | Standard      | English  |
| `change-mobile-light-desktop.png`  | Change mobile `/account/change-mobile` (P1)           | 1280 px | Standard      | English  |
| `change-email-light-desktop.png`   | Change email `/account/change-email` (P1)             | 1280 px | Standard      | English  |
| `applications-light-desktop.png`   | My applications `/applications` (3 rows)              | 1280 px | Standard      | English  |
| `applications-light-phone.png`     | My applications `/applications` (3 rows)              | 390 px  | Standard      | English  |
| `admit-cards-light-desktop.png`    | Admit cards `/admit-cards` (P1; owner answer OQ3 (b)) | 1280 px | Standard      | English  |
| `admit-cards-light-phone.png`      | Admit cards `/admit-cards` (P1; owner answer OQ3 (b)) | 390 px  | Standard      | English  |
| `start-category-light-desktop.png` | Start page of `wbp_cons_2024` (P1, no draft; R1-67)   | 1280 px | Standard      | English  |
| `start-category-light-phone.png`   | Start page of `wbp_cons_2024` (P1, no draft; R1-67)   | 390 px  | Standard      | English  |
