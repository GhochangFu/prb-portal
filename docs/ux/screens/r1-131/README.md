# Screens of R1-131

Pictures of the official PDF of an advertisement: the public page (`advert*`) and the page of the
console (`console-*`). The drives, the persons and the PDF are synthetic. The specs need Docker:

```bash
pnpm turbo run build --filter=portal --filter=console
export R1_131_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium
pnpm --filter portal test:e2e --project=profile e2e/profile/home/official-pdf.spec.ts
pnpm --filter console test:e2e --project=admin e2e/admin/official-pdf.spec.ts
```

The name of a file is `<page>-<theme>-<width>.png`: the theme is `light` or `dark`, and the width is
1366 px or 375 px. The pictures have 2 pixels for each CSS pixel and 256 colours: reduce the colours of
new pictures before a commit.

| Page                       | Shows                                                                   |
| -------------------------- | ----------------------------------------------------------------------- |
| `advert`                   | `/drives/wbp_si_2024` with the link to the official PDF                 |
| `advert-bn`                | The same page in Bengali                                                |
| `advert-failed`            | The message when the PDF cannot be opened                               |
| `console-empty`            | A super admin: no PDF yet, and the upload form                          |
| `console-waiting-uploader` | The uploader of a waiting PDF: another super admin must approve it      |
| `console-waiting-approver` | Another super admin: open the PDF, approve or refuse it                 |
| `console-public`           | The public PDF: download, or remove with a reason                       |
| `console-removed`          | After a removal: who removed it, when and why; a new upload is possible |
