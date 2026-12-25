# Screens of R1-104

Pictures of the help page, the sitemap and the policy pages (R1-104). They have no candidate data.
The spec `apps/portal/e2e/help-policy-shots.spec.ts` makes them:

```bash
pnpm turbo run build --filter=portal
cd apps/portal
R1_104_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --project=chromium e2e/help-policy-shots.spec.ts
```

The name of a file is `<page>-<theme>-<width>.png`: the theme is `light` or `dark`, and the width is
1366 px or 375 px. `-bn` is the Bengali page. The files have a palette of 256 colours: reduce the
colours of new pictures before a commit.

| Page               | Server                                   | Shows                                                       |
| ------------------ | ---------------------------------------- | ----------------------------------------------------------- |
| `help`             | production                               | `/help`, with the first 2 answers open                      |
| `help-bn`          | production                               | `/bn/help`: the English text with the Bengali line          |
| `sitemap`          | production                               | `/sitemap` with no policy, because each policy is a draft   |
| `sitemap-bn`       | production                               | `/bn/sitemap`                                               |
| `draft-not-found`  | production                               | `/policies/privacy`: a draft gives "Page not found"         |
| `draft-privacy`    | development, with `PORTAL_SHOW_DRAFTS=1` | `/policies/privacy` with the mark "Draft"                   |
| `draft-privacy-bn` | development, with `PORTAL_SHOW_DRAFTS=1` | `/bn/policies/privacy`: the mark and the line about English |
| `draft-about`      | development, with `PORTAL_SHOW_DRAFTS=1` | `/about` with the mark "Draft"                              |
