# Screens of R1-97

Pictures of the portal before and after the page layouts of the orange and navy look (R1-97). All
data is invented. The spec `apps/portal/e2e/profile/screens/r1-97-shots.spec.ts` makes them with
`R1_97_SCREENS=before` or `R1_97_SCREENS=after`. It has 1 test for each package, so `--grep` makes
the pictures of 1 package only.

- `before/`: the product code of `main` at `f29167c7` (after R1-96).
- `after/`: the tree of R1-97.

The name of a file is `<page>-<theme>-<width>.png`. The width is 1366 px or 375 px.

The files have a palette of 256 colours or less, as the files of R1-96: reduce the colours of new
pictures before a commit (the raw files are about 3 times larger).

| Package | Test        | Pages                                                                                                                                                                                    |
| ------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A       | TC-R1-97-42 | `home-0-open`, `home-1-open`, `home-2-open` (0, 1 and 2 open drives), the same with `-bn` (Bengali), `home-candidate` (with a session)                                                   |
| B       | TC-R1-97-58 | `dashboard-new` (new candidate, no open drive), `dashboard-draft`, `dashboard-applications`                                                                                              |
| C       | TC-R1-97-77 | `profile`, `profile-edit`, `advertisements`, `application-start`, `application-step-1`, `documents`, `preview`, `preview-edit-window`, `submitted`, `applications`, `applications-empty` |
| D       | TC-R1-97-86 | `sign-up-password` (empty field), `sign-up-password-typed` (12 characters)                                                                                                               |
