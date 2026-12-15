# Screenshots of R1-59 (application form in layout A)

Taken on 2026-12-14 (again on 2026-12-15 after the review fixes of PR #80) at device pixel ratio 2, for the body of the R1-59 pull request. They show the
live application form on the e2e stack with synthetic accounts (the accounts of the e2e world; no
real person). The clock of the drives is `T1` (10 March 2024), so the saved text is "12:00 pm".

The spec `apps/portal/e2e/profile/drives/layout-screens.spec.ts` opens each page in a normal run.
It writes the files only when the environment variable `R1_59_SCREENS` is `1`:

```bash
pnpm turbo run build --filter=portal
cd apps/portal
R1_59_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --project=profile e2e/profile/drives/layout-screens.spec.ts
```

After the capture, the files were reduced to 256 colours (Pillow, median cut, no dither) to keep
them small.

| File                             | Page                                       | Width   | Theme         | Language |
| -------------------------------- | ------------------------------------------ | ------- | ------------- | -------- |
| `start-light-desktop.png`        | Start page (P1, no draft)                  | 1280 px | Standard      | English  |
| `start-light-phone.png`          | Start page (P1, no draft)                  | 390 px  | Standard      | English  |
| `start-dark-desktop.png`         | Start page (P1, no draft)                  | 1280 px | Dark          | English  |
| `start-dark-phone.png`           | Start page (P1, no draft)                  | 390 px  | Dark          | English  |
| `start-contrast-desktop.png`     | Start page (P1, no draft)                  | 1280 px | High contrast | English  |
| `start-contrast-phone.png`       | Start page (P1, no draft)                  | 390 px  | High contrast | English  |
| `step1-light-desktop.png`        | Step 1, Personal details (P6, both groups) | 1280 px | Standard      | English  |
| `step1-light-phone.png`          | Step 1, Personal details (P6, both groups) | 390 px  | Standard      | English  |
| `step1-dark-desktop.png`         | Step 1, Personal details (P6, both groups) | 1280 px | Dark          | English  |
| `step1-dark-phone.png`           | Step 1, Personal details (P6, both groups) | 390 px  | Dark          | English  |
| `step1-contrast-desktop.png`     | Step 1, Personal details (P6, both groups) | 1280 px | High contrast | English  |
| `step1-contrast-phone.png`       | Step 1, Personal details (P6, both groups) | 390 px  | High contrast | English  |
| `step2-light-desktop.png`        | Step 2, Service (P1, HG8)                  | 1280 px | Standard      | English  |
| `step2-light-phone.png`          | Step 2, Service (P1, HG8)                  | 390 px  | Standard      | English  |
| `step2-dark-desktop.png`         | Step 2, Service (P1, HG8)                  | 1280 px | Dark          | English  |
| `step2-dark-phone.png`           | Step 2, Service (P1, HG8)                  | 390 px  | Dark          | English  |
| `step2-contrast-desktop.png`     | Step 2, Service (P1, HG8)                  | 1280 px | High contrast | English  |
| `step2-contrast-phone.png`       | Step 2, Service (P1, HG8)                  | 390 px  | High contrast | English  |
| `step3-light-desktop.png`        | Step 3, Education (P1, draft D2)           | 1280 px | Standard      | English  |
| `step3-light-phone.png`          | Step 3, Education (P1, draft D2)           | 390 px  | Standard      | English  |
| `step3-dark-desktop.png`         | Step 3, Education (P1, draft D2)           | 1280 px | Dark          | English  |
| `step3-dark-phone.png`           | Step 3, Education (P1, draft D2)           | 390 px  | Dark          | English  |
| `step3-contrast-desktop.png`     | Step 3, Education (P1, draft D2)           | 1280 px | High contrast | English  |
| `step3-contrast-phone.png`       | Step 3, Education (P1, draft D2)           | 390 px  | High contrast | English  |
| `step2-bn-light-desktop.png`     | Step 2, Service (HG8)                      | 1280 px | Standard      | Bengali  |
| `step2-errors-light-desktop.png` | Step 2 with the 5 errors of TC-R1-59-37    | 1280 px | Standard      | English  |
