# Screens of R1-103

Pictures of the public page of an advertisement and of the home page that links to it (R1-103). They
have no candidate data. The spec `apps/portal/e2e/profile/home/advert-shots.spec.ts` makes them. It
needs Docker:

```bash
pnpm turbo run build --filter=portal
cd apps/portal
R1_103_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --project=profile e2e/profile/home/advert-shots.spec.ts
```

The name of a file is `<page>-<theme>-<width>.png`: the theme is `light` or `dark`, and the width is
1366 px or 375 px. The pictures have 2 pixels for each CSS pixel and a palette of 256 colours: reduce
the colours of new pictures before a commit.

| Page      | Clock        | Shows                                                             |
| --------- | ------------ | ----------------------------------------------------------------- |
| `open`    | 6 April 2024 | `/drives/wbp_si_2024` for a visitor: an open advertisement        |
| `open-bn` | 6 April 2024 | `/bn/drives/wbp_si_2024`                                          |
| `soon`    | 3 March 2024 | `/drives/wbp_si_2024` before the first day: no action to apply    |
| `closed`  | 6 April 2024 | `/drives/kp_cons_2024` after the last date: no action to apply    |
| `home`    | 1 April 2024 | `/`: "See the advertisement" and the notices link to the new page |
