# Screenshots of R1-78 (profile in layout A)

Taken on 2026-12-17 (the 10 form pictures again on 2026-12-18, after the required note moved before the fields) at device pixel ratio 1, for the body of the R1-78 pull request. They show the
live portal on the e2e stack with synthetic accounts (the accounts of the e2e world; no real
person). `FULL` is the complete profile of `A1` (the seed `seedFull`, then the languages `LANG1`
and the Aadhaar number `AA1`). `OLD` is a profile of `A1` with no marital status and no marks or
grade (the 2 notices of R1-61). `EMPTY` is `A2` with no profile row.

The spec `apps/portal/e2e/profile/layout-a/shots.spec.ts` opens each page in a normal run. It
writes the files only when the environment variable `R1_78_SCREENS` is `1`:

```bash
pnpm turbo run build --filter=portal
cd apps/portal
R1_78_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --project=profile e2e/profile/layout-a/shots.spec.ts
```

The spec scrolls the page to the top before each picture, so the sticky section list is at the
left of the first card. After the capture, the files were reduced to 256 colours (Pillow, median
cut, no dither) to keep them small.

| File                                     | Page                                                                | Width   | Theme         | Language |
| ---------------------------------------- | ------------------------------------------------------------------- | ------- | ------------- | -------- |
| `profile-light-desktop.png`              | Profile `/profile` (`FULL`)                                         | 1280 px | Standard      | English  |
| `profile-light-phone.png`                | Profile `/profile` (`FULL`)                                         | 375 px  | Standard      | English  |
| `profile-dark-desktop.png`               | Profile `/profile` (`FULL`)                                         | 1280 px | Dark          | English  |
| `profile-contrast-desktop.png`           | Profile `/profile` (`FULL`)                                         | 1280 px | High contrast | English  |
| `profile-bn-light-desktop.png`           | Profile `/bn/profile` (`FULL`)                                      | 1280 px | Standard      | Bengali  |
| `profile-bn-light-phone.png`             | Profile `/bn/profile` (`FULL`)                                      | 375 px  | Standard      | Bengali  |
| `profile-old-light-desktop.png`          | Profile `/profile` (`OLD`, the 2 notices)                           | 1280 px | Standard      | English  |
| `profile-saved-light-desktop.png`        | Profile `/profile?saved=personal#personal` (saved text in the head) | 1280 px | Standard      | English  |
| `personal-form-light-desktop.png`        | Personal form `?edit=personal` with `Married` and `Others` (`FULL`) | 1280 px | Standard      | English  |
| `personal-form-light-phone.png`          | Personal form `?edit=personal` with `Married` and `Others` (`FULL`) | 375 px  | Standard      | English  |
| `personal-form-bn-light-desktop.png`     | Personal form `/bn/profile?edit=personal`, `Married` and `Others`   | 1280 px | Standard      | Bengali  |
| `personal-form-errors-light-desktop.png` | Personal form after Save with 5 errors (`EMPTY`)                    | 1280 px | Standard      | English  |
| `address-form-light-desktop.png`         | Address form `?edit=address` with the answer No (`FULL`)            | 1280 px | Standard      | English  |
| `address-form-light-phone.png`           | Address form `?edit=address` with the answer No (`FULL`)            | 375 px  | Standard      | English  |
| `education-form-light-desktop.png`       | Education form `?edit=education` (`FULL`, 2 qualifications)         | 1280 px | Standard      | English  |
| `languages-form-light-desktop.png`       | Languages form `?edit=languages` (`FULL`)                           | 1280 px | Standard      | English  |
| `aadhaar-form-light-desktop.png`         | Aadhaar form `?edit=aadhaar` (`FULL`)                               | 1280 px | Standard      | English  |
| `aadhaar-remove-light-desktop.png`       | Remove the Aadhaar number `?edit=aadhaar&remove=1` (`FULL`)         | 1280 px | Standard      | English  |
