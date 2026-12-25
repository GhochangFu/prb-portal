# R1-103 Public advertisement page: test cases

Roadmap item: R1-103, "Public advertisement page: everyone can read an advertisement (dates, fee, rules,
documents) with no log-in; the home page links to it". Depends on R1-97. There is no lead brief. These
cases come before the build. The plan is `R1-103-public-advertisement.md`.

Sources: the task of the owner (2026-12-25); the ROADMAP.md row; owner answer Q9 of R1-97; design §8, §14, §16
and §18; `docs/design-system/samples/orange-navy/sample.html`.

## Gates of delivery.md §3 for this item

- **Audit (design §14).** The item changes no data. TC-R1-103-14 shows that a read writes nothing.
- **Permission (design §16).** The page and the route are public. TC-R1-103-12, 13, 14, 30 and 31 show that
  only published versions and only the listed keys are public.
- **Repeated request, and 2 requests at the same time.** The item only reads. TC-R1-103-17: parallel
  requests share 1 load.
- **Legacy problems (00-summary §5).** Problem 10 (error detail): TC-R1-103-18 and 30.

## Fixed values

| Name     | Value                                                                                   |
| -------- | --------------------------------------------------------------------------------------- |
| `D4`     | The 4 drives of `drives/`: `kp_si_2023`, `kp_cons_2024`, `wbp_cons_2024`, `wbp_si_2024` |
| `EFR`    | The fixture `packages/drives/test/fixtures/efr_test/v1.json`                            |
| `ADS`    | `GET /candidate/v1/public/advertisements`                                               |
| `C1`     | 2024-04-06T06:30Z: only `wbp_si_2024` is open                                           |
| `C2`     | 2024-04-01T06:30Z: `wbp_cons_2024` and `wbp_si_2024` are open                           |
| `C3`     | 2024-03-10T06:30Z: 3 drives are open and `kp_si_2023` is closed                         |
| `C0U`    | 2024-02-20T06:30Z: 3 drives open soon                                                   |
| `t_edit` | A copy of `wbp_cons_2024` with an edit window that has fields                           |

## A. The public facts (`@prb/eligibility`, unit)

| ID           | Given                                                                                              | Then                                                                                                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-103-01 | Each drive of `D4`                                                                                 | The facts have the age date, 1 row for each age band and each fee row, and 1 text for each eligibility rule, in English and Bengali. `moreRules` is false                                                                  |
| TC-R1-103-02 | Fee rows with a condition, with no condition, with no `online` channel                             | Each row has its group and its online total in paise. No `online` channel: no amount. A row after a row with no condition is left out: it never applies                                                                    |
| TC-R1-103-03 | Age bands with a condition, with none, with a service rule; a drive with no age                    | The limits and the service values are in the row. A row after a band with no condition is left out, but after a band with a service rule only the other bands with a service rule are left out. No age: no date and no row |
| TC-R1-103-04 | The pick lists gender and category; a field `ews` with no option E; a required list with `limitBy` | The options in the order of the file. EWS shows 1 time. An option with `allowedFor` names its category, for example "Rabha (ST)". A list that is not required is left out                                                  |
| TC-R1-103-05 | Documents with and with no `requiredIf`, with and with no own file limits                          | Label, condition text and the file rule of `documentUploadRule`                                                                                                                                                            |
| TC-R1-103-06 | A rule, a fee row, an age band and a document whose text cannot be made (an area with no name)     | No generic text shows as a rule: the rule is left out. A row keeps its amount with the generic group. `moreRules` is true. The caller gets the ID and the cause only                                                       |
| TC-R1-103-07 | A drive with posts, and one with none                                                              | Names and total in the order of the file; an empty list                                                                                                                                                                    |
| TC-R1-103-08 | The facts of each drive                                                                            | Exactly the fixed keys. No rule ID, no field ID, no staff value and no version number                                                                                                                                      |
| TC-R1-103-09 | The first and the last millisecond of the window and of the edit window                            | `upcoming`, `open` and `closed` change at the same millisecond as `publicDriveAt`. A closed drive stays, and its edit window stays with the state `closed`                                                                 |
| TC-R1-103-10 | A correct answer; answers with a missing key, a wrong type; an answer with a new key               | The parser gives the answer; `null`; the new key is dropped                                                                                                                                                                |

## B. The route (`apps/api`, integration)

| ID           | Given / When                                                                        | Then                                                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-103-11 | `D4` is published, `C3`; `ADS` with no cookie                                       | 200 with `now` and the 4 drives; `kp_si_2023` is there after its last date; the portal makes the state (19, 23). The facts are those of the drive files   |
| TC-R1-103-12 | Version 2 in each state that is not published; a drive that has only such a version | The answer shows version 1 only. The drive with no published version, its name and its code are not in the answer                                         |
| TC-R1-103-13 | The answer for `D4` and `t_edit`                                                    | Exactly the fixed keys                                                                                                                                    |
| TC-R1-103-14 | `ADS` with and with no session; the other methods                                   | The same body, no `Set-Cookie`, `no-store`, and nothing is written. POST, PUT, PATCH and DELETE need a session. The list of public routes has 1 new route |
| TC-R1-103-15 | The limit of 1 address is used up on `/public/drives`                               | `ADS` gives 429 with `Retry-After`: the 2 routes share 1 limit                                                                                            |
| TC-R1-103-16 | A drive with an area rule; then the master tables cannot be read                    | The rule has the names of the subdivisions. Then: 200, the drive stays, `moreRules` is true, 1 log line with no file content                              |
| TC-R1-103-17 | Parallel requests to the 2 routes with an empty cache                               | 1 load. The answer of `/public/drives` has its old keys                                                                                                   |
| TC-R1-103-18 | The database gives an error, with an empty cache                                    | 500 with the standard body and no detail. It is not an empty list                                                                                         |

## C. The portal (`apps/portal`, unit)

| ID           | Given / When                                                                           | Then                                                                                                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-103-19 | `loadAdvertisement` with a known code, an unknown code, `__proto__`, an API error      | `ok`; `not_found`; `not_found`; `unavailable`. The state uses the time now, not the time of the copy                                                                                                                        |
| TC-R1-103-20 | 2 visits in the time of the copy; a visit with a cookie                                | 1 request to the API, and it has no cookie. After an API error the old copy serves                                                                                                                                          |
| TC-R1-103-21 | An open drive, a visitor                                                               | 1 `h1`, "Open now", number, dates, time left, fee, age date, tables, rules, uploads. The actions are "Log in to apply" and "Sign up"                                                                                        |
| TC-R1-103-22 | An open drive, a candidate                                                             | The action goes to the start page of the drive. The rest of the page is equal                                                                                                                                               |
| TC-R1-103-23 | An upcoming drive; a closed drive; `t_edit` before, in and after its edit window       | "Opens on ..." and no action to apply; "closed" and no action to apply; the dates and the state of the edit window                                                                                                          |
| TC-R1-103-24 | No fee; fee 0; no age; posts; documents; `moreRules`; more than 1 row; names with HTML | Each part has a correct text or is not there. No empty table or list. `moreRules` shows a note. HTML shows as text. A line with a service rule before a line with none: a note says that the later line can apply (rule O4) |
| TC-R1-103-25 | Each `D4` page and `EFR` in Bengali                                                    | Texts, digits, dates and amounts are Bengali. The number of the advertisement is in `lang="en"`                                                                                                                             |
| TC-R1-103-26 | The home page at `C0U`, `C1`, `C2`, visitor and candidate                              | Each open panel, each drive that opens soon and each open, near and version notice links to its page, also below `/bn`. "Log in to see the advertisement" is gone. The edit notice does not change                          |
| TC-R1-103-27 | The menu, the title, the list of the pages, the language link                          | `adverts` is marked; "name – Advertisements – WBPRB"; the page is in `SITE_PAGES`; EN and BN link to each other                                                                                                             |
| TC-R1-103-28 | The text files                                                                         | Each new key is in the 2 languages, with the same placeholders. The keys of earlier items do not change, but for the removed key                                                                                            |

## D. In the browser (`apps/portal`, e2e)

| ID           | Given / When                                                                                    | Then                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-103-29 | A visitor at `C1` clicks the link of the panel, in the 2 languages, also with no JavaScript     | The page of the advertisement opens with no log-in. No space between the values of 1 line. The language link goes to the same advertisement |
| TC-R1-103-30 | `/drives/none`, `/drives/__proto__`, `/drives/%2e%2e`, a drive that is only a draft; also `/bn` | 404 and the standard page; `%2e%2e` is the parent folder, so it gives the home page or a redirect to it. No page tells that a draft exists  |
| TC-R1-103-31 | 2 candidates and 1 visitor open the page                                                        | No name, number, e-mail or birth date of a candidate in the page of the visitor, in `main` or in a log. `no-store`                          |
| TC-R1-103-32 | LOOK(page) at `C1`: visitor open, candidate open, closed                                        | 3 themes, 2 languages, 5 widths, 3 text sizes: axe, reflow, focus, contrast, targets                                                        |
| TC-R1-103-33 | The page of each window state                                                                   | The pictures of `docs/ux/screens/r1-103/` (only with `R1_103_SCREENS=1`)                                                                    |
| TC-R1-103-34 | A visitor clicks "Log in to apply" and logs in                                                  | The candidate comes to the start page of this drive                                                                                         |
