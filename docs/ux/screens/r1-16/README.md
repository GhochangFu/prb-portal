# Screenshots of R1-16 (preview and submit)

Taken on 2026-12-15 at device pixel ratio 2, for the body of the R1-16 pull request. They show the
live preview, the refusals of the server, the confirmation and the read-only form on the e2e stack
with the synthetic account P1 of the e2e world (draft D4; no real person) and generated test
pictures. The clock of the drives is `T1` (10 March 2024), so the submit time is "12:00 pm".

The spec `apps/portal/e2e/profile/drives/submit-screens.spec.ts` opens each state in a normal run.
It writes the files only when the environment variable `R1_16_SCREENS` is `1`:

```bash
pnpm turbo run build --filter=portal
cd apps/portal
R1_16_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --project=profile e2e/profile/drives/submit-screens.spec.ts
```

After the capture, the files were reduced to 256 colours (Pillow, median cut, no dither) to keep
them small. The pages are full pages. In the `changed` screens the preview shows the new name with no
box ticked, and the message of the refusal is visible in the notice above the answers (the live
region reads it too; review round 2 fix 1, captured again on 2026-12-15).

| Screen                                                                                  | Width   | Theme         | Language | File                              |
| --------------------------------------------------------------------------------------- | ------- | ------------- | -------- | --------------------------------- |
| Preview, checklist, declaration and place filled (draft D4)                             | 1280 px | Standard      | English  | `preview-light-desktop.png`       |
| Preview, checklist, declaration and place filled (draft D4)                             | 390 px  | Standard      | English  | `preview-light-phone.png`         |
| Preview, checklist, declaration and place filled (draft D4)                             | 1280 px | Dark          | English  | `preview-dark-desktop.png`        |
| Preview, checklist, declaration and place filled (draft D4)                             | 390 px  | Dark          | English  | `preview-dark-phone.png`          |
| Preview, checklist, declaration and place filled (draft D4)                             | 1280 px | High contrast | English  | `preview-contrast-desktop.png`    |
| Preview, checklist, declaration and place filled (draft D4)                             | 390 px  | High contrast | English  | `preview-contrast-phone.png`      |
| Preview, checklist, declaration and place filled (draft D4)                             | 1280 px | Standard      | Bengali  | `preview-bn-light-desktop.png`    |
| Preview with the client errors (nothing ticked, no place; TC-R1-16-17)                  | 1280 px | Standard      | English  | `errors-light-desktop.png`        |
| Preview with the client errors (nothing ticked, no place; TC-R1-16-17)                  | 390 px  | Standard      | English  | `errors-light-phone.png`          |
| Preview with the client errors (nothing ticked, no place; TC-R1-16-17)                  | 1280 px | Dark          | English  | `errors-dark-desktop.png`         |
| Preview with the client errors (nothing ticked, no place; TC-R1-16-17)                  | 390 px  | Dark          | English  | `errors-dark-phone.png`           |
| Preview with the client errors (nothing ticked, no place; TC-R1-16-17)                  | 1280 px | High contrast | English  | `errors-contrast-desktop.png`     |
| Preview with the client errors (nothing ticked, no place; TC-R1-16-17)                  | 390 px  | High contrast | English  | `errors-contrast-phone.png`       |
| Preview with the client errors (nothing ticked, no place; TC-R1-16-17)                  | 1280 px | Standard      | Bengali  | `errors-bn-light-desktop.png`     |
| Server refusal 409 `profile_incomplete` (D5, no address) with the profile link          | 1280 px | Standard      | English  | `incomplete-light-desktop.png`    |
| Server refusal 409 `profile_incomplete` (D5, no address) with the profile link          | 390 px  | Standard      | English  | `incomplete-light-phone.png`      |
| Server refusal 409 `profile_incomplete` (D5, no address) with the profile link          | 1280 px | Dark          | English  | `incomplete-dark-desktop.png`     |
| Server refusal 409 `profile_incomplete` (D5, no address) with the profile link          | 390 px  | Dark          | English  | `incomplete-dark-phone.png`       |
| Server refusal 409 `profile_incomplete` (D5, no address) with the profile link          | 1280 px | High contrast | English  | `incomplete-contrast-desktop.png` |
| Server refusal 409 `profile_incomplete` (D5, no address) with the profile link          | 390 px  | High contrast | English  | `incomplete-contrast-phone.png`   |
| Server refusal 409 `profile_incomplete` (D5, no address) with the profile link          | 1280 px | Standard      | Bengali  | `incomplete-bn-light-desktop.png` |
| Server refusal 409 `profile_changed` (checklist digest; name changed, preview reloaded) | 1280 px | Standard      | English  | `changed-light-desktop.png`       |
| Server refusal 409 `profile_changed` (checklist digest; name changed, preview reloaded) | 390 px  | Standard      | English  | `changed-light-phone.png`         |
| Server refusal 409 `profile_changed` (checklist digest; name changed, preview reloaded) | 1280 px | Dark          | English  | `changed-dark-desktop.png`        |
| Server refusal 409 `profile_changed` (checklist digest; name changed, preview reloaded) | 390 px  | Dark          | English  | `changed-dark-phone.png`          |
| Server refusal 409 `profile_changed` (checklist digest; name changed, preview reloaded) | 1280 px | High contrast | English  | `changed-contrast-desktop.png`    |
| Server refusal 409 `profile_changed` (checklist digest; name changed, preview reloaded) | 390 px  | High contrast | English  | `changed-contrast-phone.png`      |
| Server refusal 409 `profile_changed` (checklist digest; name changed, preview reloaded) | 1280 px | Standard      | Bengali  | `changed-bn-light-desktop.png`    |
| Confirmation page after the submit                                                      | 1280 px | Standard      | English  | `submitted-light-desktop.png`     |
| Confirmation page after the submit                                                      | 390 px  | Standard      | English  | `submitted-light-phone.png`       |
| Confirmation page after the submit                                                      | 1280 px | Dark          | English  | `submitted-dark-desktop.png`      |
| Confirmation page after the submit                                                      | 390 px  | Dark          | English  | `submitted-dark-phone.png`        |
| Confirmation page after the submit                                                      | 1280 px | High contrast | English  | `submitted-contrast-desktop.png`  |
| Confirmation page after the submit                                                      | 390 px  | High contrast | English  | `submitted-contrast-phone.png`    |
| Confirmation page after the submit                                                      | 1280 px | Standard      | Bengali  | `submitted-bn-light-desktop.png`  |
| Read-only form after the submit (`?section=service`)                                    | 1280 px | Standard      | English  | `readonly-light-desktop.png`      |
| Read-only form after the submit (`?section=service`)                                    | 390 px  | Standard      | English  | `readonly-light-phone.png`        |
| Read-only form after the submit (`?section=service`)                                    | 1280 px | Dark          | English  | `readonly-dark-desktop.png`       |
| Read-only form after the submit (`?section=service`)                                    | 390 px  | Dark          | English  | `readonly-dark-phone.png`         |
| Read-only form after the submit (`?section=service`)                                    | 1280 px | High contrast | English  | `readonly-contrast-desktop.png`   |
| Read-only form after the submit (`?section=service`)                                    | 390 px  | High contrast | English  | `readonly-contrast-phone.png`     |
| Read-only form after the submit (`?section=service`)                                    | 1280 px | Standard      | Bengali  | `readonly-bn-light-desktop.png`   |
