# Screenshots of R1-60 (upload step with the legacy content)

Taken on 2026-12-15 at device pixel ratio 2, for the body of the R1-60 pull request. They show the
live upload step on the e2e stack with synthetic accounts (the accounts of the e2e world; no real
person) and generated test pictures (no photo or signature of a real person). The clock of the
drives is `T1` (10 March 2024) for `wbp_cons_2024` and `T_DOCS` (10 March 2022) for `t_docs_2024`.

The spec `apps/portal/e2e/profile/drives/legacy-screens.spec.ts` opens each state in a normal run.
It writes the files only when the environment variable `R1_60_SCREENS` is `1`:

```bash
pnpm turbo run build --filter=portal
cd apps/portal
R1_60_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --project=profile e2e/profile/drives/legacy-screens.spec.ts
```

After the capture, the files were reduced to 256 colours (Pillow, median cut, no dither) to keep
them small. The pages are full pages; the windows are the screen (1280 × 800) as it shows them.

| File                                   | State                                                                                               | Width   | Theme         | Language |
| -------------------------------------- | --------------------------------------------------------------------------------------------------- | ------- | ------------- | -------- |
| `step-light-desktop.png`               | Step 4, D3F with both declarations ticked                                                           | 1280 px | Standard      | English  |
| `step-light-phone.png`                 | Step 4, D3F with both declarations ticked                                                           | 390 px  | Standard      | English  |
| `step-dark-desktop.png`                | Step 4, D3F with both declarations ticked                                                           | 1280 px | Dark          | English  |
| `step-dark-phone.png`                  | Step 4, D3F with both declarations ticked                                                           | 390 px  | Dark          | English  |
| `step-contrast-desktop.png`            | Step 4, D3F with both declarations ticked                                                           | 1280 px | High contrast | English  |
| `step-contrast-phone.png`              | Step 4, D3F with both declarations ticked                                                           | 390 px  | High contrast | English  |
| `step-bn-light-desktop.png`            | Step 4, D3F with both declarations ticked                                                           | 1280 px | Standard      | Bengali  |
| `rules-photo-light-desktop.png`        | Rules and samples window, Photo tab (D3)                                                            | 1280 px | Standard      | English  |
| `rules-signature-light-desktop.png`    | Rules and samples window, Signature tab (D3)                                                        | 1280 px | Standard      | English  |
| `crop-photo-rotated-light-desktop.png` | Crop window of the photo after 1 Rotate right, print size preview                                   | 1280 px | Standard      | English  |
| `crop-signature-light-desktop.png`     | Crop window of the signature, print size preview                                                    | 1280 px | Standard      | English  |
| `docs-light-desktop.png`               | Document table of `t_docs_2024` (P7): caste certificate uploaded with Download, 2 rows "Not needed" | 1280 px | Standard      | English  |
| `docs-light-phone.png`                 | Document table of `t_docs_2024` (P7) as stacked rows                                                | 390 px  | Standard      | English  |
