# Candidate UI revamp: compact layout A and the legacy form content

- Date: 2026-12-12
- Status: approved by the owner on 2026-12-12 (builder check done; owner answers D2, D5 to D9 included)
- Owner input: UX walk-through of 2026-12-12 on the local stack (screens of R1-13, R1-14, R1-15 and the
  profile of R1-12)
- Related: design document `docs/superpowers/specs/2026-12-05-prb-portal-design.md`, UX design
  `docs/ux/README.md` (R1-38), design system `docs/design-system/` and its `OWNER-DECISIONS.md`
- Inputs kept outside the repo (owner folder `ux-review/`): screen gallery `index.html`, mockups
  `compact-layouts.html`, legacy comparison `legacy-form-gap.md`. Section 9 copies the content of the
  legacy comparison that the build needs.

## 1. Intent

The owner walked through all application screens on the local stack. The owner said:

- "The overall screen design doesn't look good for all of the screens. ... There are lots of gaps
  between the items ... It should be more compact and professional."
- "There are lots of open places on the page, which is kind of distracting, especially in the
  desktop view."
- "Make sure all those instructions and all the detailed information are there in the legacy
  system's application form and should also be presented in this particular application form too.
  Along with the field names, fields, and stuff."

The candidate portal works, but on a desktop it uses about half of the screen width, and each field
takes a full line. The legacy application form gave the candidate many instructions (photo rules,
print sizes, sample pictures, declarations) and asked fields that the new form does not ask. The
Board uses this content to reject bad photos and to decide cases. The revamp makes the screens
compact and puts all legacy content back.

## 2. Goals, non-goals, anti-goals

**Goals**

1. Layout A "Workspace" (owner choice, section 4) on all candidate screens, first on the
   application form.
2. On a 1280 px desktop, a form step of 6 to 9 fields fits on 1 screen without a scroll.
3. Every instruction, note, declaration and field of the legacy 2024 application form is in the new
   form, in English and Bengali (section 8 and 9).
4. The defects of the walk-through are fixed (section 7).

**Non-goals**

- No change to the rules engine, the eligibility results, the upload checks or the API contracts,
  except the additions of section 9.
- No change to the admin console: the compact tokens apply to the portal only (section 6.1).
- No change of colours, fonts or icons. The Harbor Fog palette and the fonts stay.
- No preview, declaration or submit step. R1-16 builds them in this layout (section 10).

**Anti-goals** (the revamp fails if one of these happens, also when the screens look good)

- A WCAG 2.1 AA or GIGW check that passed before fails after the revamp.
- A phone user gets small touch targets or a horizontal scroll.
- An instruction of the legacy form is lost or changes its meaning.
- A Bengali label is cut or overlaps.

## 3. Constraints

- WCAG 2.1 AA and the GIGW items of `docs/ux/README.md` §10 and §14 stay. The text-size control
  (A-, A, A+), the 3 themes (Standard, Dark, High contrast) and the language switch stay.
- Owner decisions 1 to 8 of `docs/design-system/OWNER-DECISIONS.md` stay, except where section 5
  changes them.
- Fonts are hosted with the app (decision 4). No third-party request.
- The candidate texts are in `packages/ui/i18n/en.json` and `bn.json`; every new text has both.
- Each roadmap item follows the delivery model: plan, test cases first, cloud build session, review,
  19 green checks (16 before R1-98), merge on the owner's word.

## 4. Approaches

The owner saw 3 compact options as mockups (`ux-review/compact-layouts.html`) and chose **A**.

| Option                           | Description                                                                                                                                   | Trade-off                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **A. Workspace (chosen)**        | Horizontal stepper and a one-line application strip at the top; fields in 3 columns; a narrow side column with the eligibility check and help | Best use of a wide screen; modern portal look; needs a responsive field grid |
| B. Side menu and label-left rows | A fixed side menu with progress; 1 row for each field, English and Bengali label on the left; Save bar fixed at the bottom                    | Easy to scan like a printed form; less dense than A                          |
| C. Numbered sheet                | The tab strip and numbered rows of the legacy form in the new colours                                                                         | Most dense and familiar to Board staff; looks older; little room for help    |

## 5. Owner decisions of 2026-12-12

| No. | Decision                                                                                                                                                                                                                                                                              | Changes                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Layout A for all candidate screens, application form first                                                                                                                                                                                                                            | `docs/ux/README.md` §5.2 (3 columns with vertical steps) and the design-system rule "One column, at `form-max`" (`Application-form.md`)                  |
| D2  | The header is 1 bar of 56 px with a small Harbor Fog wave band of 16 px under it (the same 4 layered waves, lower). The header is about 72 px high                                                                                                                                    | Owner decision 7 (wave band 46 px high)                                                                                                                  |
| D3  | All legacy instructions, notes, declarations and fields are in the new form                                                                                                                                                                                                           | `docs/ux/README.md` §5.3 ("The Board asks the religion only when a rule of the drive needs it")                                                          |
| D4  | New sample pictures: neutral illustrations, no real person. The 4 legacy sample files are not reused                                                                                                                                                                                  | —                                                                                                                                                        |
| D5  | A profile that becomes incomplete because of the new required profile fields (section 9.2) does not block a draft. The profile shows the section as incomplete with a notice; the candidate can start and fill drafts; the final submit (R1-16) refuses until the profile is complete | The current rule "an incomplete profile cannot start an application" stays for the fields that are required today; the new fields do not take part in it |
| D6  | A drive can use a **live photo** in place of the uploaded photo. A switch of the drive configuration sets it, off by default. When it is on, the candidate takes the photo with the camera and cannot upload a photo file (section 8.9)                                               | —                                                                                                                                                        |
| D7  | Live photo, no camera: the step offers "Continue on your phone" with a QR code and a short link; the QR code is the only key (an SMS link or an OTP to the mobile was considered and not chosen); the safeguards of 8.9 apply. There is no upload fallback                            | —                                                                                                                                                        |
| D8  | No liveness check in the first build. Liveness and face match come with the DigiLocker item (R1-64)                                                                                                                                                                                   | —                                                                                                                                                        |
| D9  | DigiLocker item (later): a mismatch between the DigiLocker photo and the live photo puts a "photo mismatch" flag with the match score on the application for staff review. There is no automatic rejection                                                                            | —                                                                                                                                                        |

## 6. Layout A in detail

### 6.1 Page frame (all candidate screens)

- **Header**: 1 bar, 56 px high on a desktop: logo and the Board name (English and Bengali), the
  main menu (Dashboard, Advertisements, My applications, Admit cards, Profile), the text-size,
  theme and language controls as compact buttons, the candidate name and registration number,
  Log out. The wave band of 16 px is under the bar (D2).
- **Skip link** stays first.
- **Content width**: `--container-max` goes from 1200 px to 1320 px. The page padding is 28 px on
  a desktop and 16 px on a phone.
- **Footer**: compact, 2 rows; it sticks to the bottom of a short page (no empty band below it).
- **Phone (< 768 px)**: the header is 1 row of 56 px with the logo, the menu button and Log out; the
  controls go into the menu. The form content starts in the first screen.
- **Wave band (D2)**: 16 px high on a desktop and a phone. High contrast: a plain line, as today.
- **Scope of the compact tokens**: the portal only. The console keeps its current sizes; the
  compact values apply under a portal-level class or a portal token file, not in the shared root
  of `tokens.css`. `--container-max` changes for the portal only.

### 6.2 Application form

Order from the top:

1. **Breadcrumb** (12 px text).
2. **Title line**: the post name (21 px) and, on the same line at the right, the **application
   strip**: Advt. no. | Category | Fee | Last date. The last date has the warning colours.
3. **Stepper**: 1 horizontal bar with all steps: number or tick, name, state ("Completed",
   "In progress", "Not started", "Locked"). The current step has the primary-soft background and a
   3 px primary line at the bottom. A completed step shows a tick. A completed step and a step in
   progress are links; the current step, a step not started and a locked step are not links (owner
   answer of 2026-12-15, PR #80). "Preview and submit" shows as "Locked" until R1-16 exists and all
   steps are complete.
   On a phone: 1 line "Step 2 of 5: Service" and a "All steps" button that opens the list.
4. **Main grid**: the step card (flexible width) and a side column of 300 px.
   - **Step card**: head (step title, "Step n of N", and "Draft saved at 2:54 pm" at the right),
     body, foot (primary "Save and continue", secondary "Save draft" if R1-14 has it, the text
     "Fields marked * are required" at the right).
   - **Groups**: the body is split into groups with a small capital heading ("From your profile",
     "For this advertisement"). The profile values are read-only fields with a dashed border and an
     "Edit profile" link in the group heading (not 1 hint under each field).
   - **Field grid**: 3 columns at ≥ 1200 px, 2 columns from 768 to 1199 px, 1 column below 768 px. A
     field can span 2 or 3 columns (long text, address, radio groups with long labels). The drive
     configuration does not set the span; the field type sets it (section 6.4).
   - **Side column**: card "Eligibility check" as a compact table (rule | result badge), card "Help"
     (information to applicants, how to apply, FAQ, raise a query). Below 1200 px the side column
     goes under the step card.
5. The green notice "You saved each step ..." is removed. The "Draft saved" text in the card head
   replaces it.

### 6.3 Density tokens

New tokens in `packages/ui/src/styles/tokens.css` (names are the builder's choice if they follow the
token naming):

| Token                            | Desktop (≥ 768 px)  | Phone |
| -------------------------------- | ------------------- | ----- |
| Input and select height          | 32 px               | 44 px |
| Gap between fields (row, column) | 10 px, 14 px        | 12 px |
| Card padding                     | 12 to 16 px         | 12 px |
| Label text                       | 12.5 px, weight 600 | 14 px |
| Body text                        | 14 px               | 16 px |
| Help text under a field          | 11.5 px             | 13 px |

The text-size control scales all of them (it sets the root size). With "A+" the layout must not
break: the field grid goes to fewer columns before a label is cut. Touch targets on a phone stay at
least 44 × 44 px. Click targets on a desktop stay at least 24 × 24 px. WCAG 2.5.8 (Target Size,
Minimum: 24 × 24 px) is level AA in WCAG 2.2, and WCAG 2.5.5 (44 × 44 px) is level AAA. The project
target stays WCAG 2.1 AA; the 24 × 24 px minimum on a desktop is a project rule.

### 6.4 Field span by type

| Field type                                                            | Span (3-column grid) |
| --------------------------------------------------------------------- | -------------------- |
| `text` with `maxLength` ≤ 60, `number`, `date`, `pick_list`, `yes_no` | 1                    |
| `text` with `maxLength` > 60                                          | 2                    |
| `pick_list` with more than 4 options shown as radios (R1-121)         | 3 (full)             |
| Address block, table (education), upload card                         | 3 (full)             |

### 6.5 Other candidate screens (after the application form)

- **Advertisements list**: cards in 2 columns on a desktop, each with the post, the advertisement
  number, the fee, the last date and the eligibility badge.
- **Start application**: the facts as a strip, the eligibility table and the "Start application"
  button in 1 card; no empty page below.
- **Profile**: the summary strip at the top; sections as cards in 2 columns of values; the section
  list on the left stays; "Edit" opens the form in the same place (PR #70).
- **Log-in, sign-up, password reset, contact change**: the new header and footer; the forms stay
  1 column (they have 2 to 4 fields) in a card of 480 px.
- **Dashboard, My applications, Admit cards**: the new frame; their content comes with their own
  items (R1-23 and later).

## 7. Defects from the walk-through

| No. | Defect                                                                                      | Fix                                                        |
| --- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| W1  | Eligibility check: the rule column was 1 word wide                                          | PR #69 (done before this design)                           |
| W2  | Profile "Edit" opened the page at the top                                                   | PR #70 (done before this design)                           |
| W3  | "Start application": the draft is made (201) but the page does not move to step 1           | The page goes to step 1 after the 201                      |
| W4  | The saved text shows 2 times (a live region and a notice)                                   | 1 visible text and 1 live region                           |
| W5  | A completed current step keeps the "current" ring and not the tick                          | The current step shows "Completed" and a tick in its badge |
| W6  | The error summary keeps "Add: Photograph" after a new error on the same field               | The summary shows the current error of each field          |
| W7  | On a phone the header takes half of the first screen                                        | Section 6.1                                                |
| W8  | An empty band shows under the footer on a short page                                        | Section 6.1                                                |
| W9  | Only the documents that are needed now show; the candidate does not know that more can come | Section 8.6                                                |
| W10 | An uploaded PDF cannot be opened, and its name does not show                                | Section 8.6                                                |

## 8. Upload step: legacy content in the new form

The exact legacy texts are in section 9.1. The new form keeps the meaning of every legacy instruction.
It corrects grammar and spelling and writes the English in plain language. The Bengali text is a new
translation. Changes of meaning are not permitted (anti-goal 3).

### 8.1 Photo card

- Title "Photograph" with "*", and the Bengali title.
- Specification chips: "JPEG", "10 KB to 50 KB", "138 × 177 pixels", **"3.5 cm × 4.5 cm"**.
- Short rule line: "Face forward, eyes open, no head covering, no dark glasses, background in clear
  contrast."
- Buttons "Choose photo" / "Replace photo" and the link **"See the rules and samples"**.
- **Declaration checkbox**: "I have seen how the photo must look, and I uploaded and cropped it
  accordingly." Required before "Save and continue". Enabled only after the candidate opened the
  rules and samples (legacy behaviour).
- An open list "Photo rules" with the 9 legacy rules (section 9.1 item P).
- A caution box: the photo must fit well inside the white box; else scan again and upload again;
  138 × 177 px or 3.5 cm × 4.5 cm.

### 8.2 Signature card

- Title **"Full signature in longhand"** with "*", and the Bengali title.
- Chips: "JPEG", "10 KB to 30 KB", "350 × 90 pixels", **"9.2 cm × 2.4 cm"**.
- **The candidate's full name** (from the profile) next to the signature preview, and the text
  "Check that the signature matches the name in your application."
- "See the rules and samples" link and the declaration checkbox "I have seen how to sign, and I
  uploaded and cropped it accordingly." (same behaviour as 8.1).
- List "Signature rules": the full name as in "Applicant's name", in longhand, with the 2 examples
  (section 9.1 item S).
- Caution box: the signature must fit inside the white box; the tails of y, g, p and the tops of T,
  E, B, P must not be cut; 350 × 90 px or 9.2 cm × 2.4 cm.

### 8.3 Warning at the top of the step

A danger notice: a recent passport-size photograph, taken in the last 3 months before the date of
the application; the Board compares it with the photographs taken at each stage; if one does not
match, the candidature can be rejected.

### 8.4 Rules and samples window

A modal with 2 tabs (Photo, Signature). Each tab has the sample pictures (D4), the lead-in text and
the rules of section 9.1. Closing the modal enables the declaration checkbox of that card. The modal
shows "Applicant name: <NAME>".

### 8.5 Crop window

Keep the R1-15 crop (exact output size, keyboard keys). Add:

- **Rotate left and right by 90°** and **Reset**.
- A **guide**: an oval for the face in the photo frame; a base line for the signature.
- A **live preview at the real print size** (3.5 × 4.5 cm or 9.2 × 2.4 cm at 96 CSS px per inch).
- "Applicant name: <NAME>" and the caution text of the card.
- The crop help text is different for the photo and the signature (no "face or signature").

### 8.6 Documents

- A compact table: Document | Needed because | File rules | Status | Action.
- All documents of the drive show. A document that is not needed now shows "Not needed" with the
  reason, so the candidate sees what can come (W9). The "Needed because" text comes from the
  `requiredIf` condition (the builder writes a readable text from the condition, or the drive file
  gives a `reason` text; see section 12).
- An uploaded document shows its file name, its size, and a **"Download"** link that gets the file
  with a short signed link, as R1-15 serves it today (W10). The API contract and planner decision
  P15 of R1-15 (download, not inline) do not change. The original file name is not stored (owner answer OQ6
  of R1-15): the "file name" is the name the browser gave in this session, or a generated name
  "<document title>.pdf" after a reload.

### 8.7 Stored declarations

The 2 declarations are stored with the draft: the text key, the text version, the language and the
time of the tick. R1-16 copies them into the submitted application and shows them in the preview
checklist ("I have checked my uploaded and cropped photo / signature").

### 8.8 Sample pictures (D4)

4 new SVG illustrations in `packages/ui` (no real person, no photograph):

1. A correct photo: head and shoulders, face forward, plain light background, inside the 138 × 177
   frame.
2. Common mistakes: 4 small frames (cap, dark glasses, side face, dark background), each with a red
   cross and a 1-line label.
3. A correct signature: "Abc Def" in a longhand style, inside the 350 × 90 frame.
4. A wrong signature: initials only, and a signature with the tails cut, each with a red cross.

The SVGs use the theme colours where they show frames and marks, so that they work in the 3 themes.
Each has a text alternative.

### 8.9 Live photo capture (D6 to D8)

**Switch.** A new optional key in the `uploads` part of the drive file: `photo.source`, with the
value `"upload"` (default, today's behaviour) or `"live"`. The drive-config check accepts it; the
other photo limits (type, size range, pixel size) stay and apply to the live photo too. The admin
console shows the switch on the drive configuration page. A change goes through the normal version
flow (2-person approval and publish). Until the visual editor (R1-30) exists, the switch is set in
the drive file. A change after the drive opens needs a new version (corrigendum); photos that
candidates uploaded before stay valid and keep the source "upload".

**Capture screen** (when `photo.source` is `"live"`):

- The photo card of 8.1 shows "Take live photo" in place of "Choose photo". No file picker.
- Before the camera starts, a notice says why the Board takes a live photo: to check the identity
  of the candidate at each stage of the recruitment, and later to compare it with the DigiLocker
  photo. The candidate ticks "I agree" to continue.
- The front camera shows with the face oval guide of 8.5 and the photo rules of 8.1. Buttons:
  "Take photo", "Take again", "Use this photo". No zoom or crop by the candidate; the app cuts the
  frame to the 138 × 177 shape around the guide.
- The result is a JPEG at the exact pixel size and in the size range of the drive, made in the
  browser as today, and it goes through the same signed upload, server check and print copy of
  R1-15. The stored file record gets `source: "live"` and the capture time. The app removes all
  metadata (EXIF).
- The declaration of 8.1 reads: "I took a live photo as the rules say." The warning of 8.3 and the
  rules and samples window of 8.4 stay.
- The signature stays an upload.

**No camera or no permission (D7).** The step shows a QR code and a short link with a one-time
code. The code is valid 10 minutes, works once, and is bound to this candidate and this draft. The
phone page asks for no log-in; it shows only the first name of the candidate and the capture screen
above. A new code makes the old code invalid; only 1 code is active for a draft. The phone page has
no other function and no link into the portal.

**Risk: a wrong person scans the QR code** (for example in a cyber cafe). The owner considered an
SMS link or an OTP to the verified mobile number and chose the QR code alone (owner answer of
2026-12-12). These safeguards keep the QR flow and limit the risk:

1. The photo from the phone is **pending** until the candidate confirms it on the desktop: the
   desktop step shows the photo with "This is my photo — use it" and "Not my photo — discard". A
   discarded photo is deleted, and the step makes a new code.
2. The QR code shows only after the candidate presses "Continue on your phone", and it hides after
   the scan (the desktop shows "Photo is being taken on a phone").
3. The application records how the photo came: `source: "live"`, `via: "this_device"` or
   `"phone"`, the time, and the IP address and browser of the phone. Staff see "Live photo taken on
   another device" in the application record.
4. At most 5 codes for a draft in 1 hour.
5. The live photo is compared with the candidate at each stage of the recruitment (warning 8.3),
   and later with the DigiLocker photo (R1-64). A candidate who lets another person send a photo
   still fails these checks.

**Not in the first build (D8).** Liveness (a check that a real person is in front of the camera),
face match, and storage of a face template. The live photo is stored like an uploaded photo.

## 9. Legacy content that the new form must hold

### 9.1 Photo and signature texts of the legacy form (exact)

Source: `legacy/portal.wbprb_conssi_2024/OnlineApplicationConstable_24/ApplicationFormCons24.aspx`
(ASPX) and `js/applicantCons24.js` (JS). The 3 drives of 2024 use the same texts; Warder 2023 too,
without the warning W.

- **Photo label** (ASPX 1576-1578): "25. Upload Photo", "(আপনার ছবি আপলোড করুন)", "Size between
  10KB and 50KB (Dimension 138px W X 177px H) ( 3.5 cm Width X 4.5 cm Height)".
- **Signature label** (ASPX 1616-1620): "26. Upload Full Signature in longhand", "(আপনার পূর্ণাঙ্গ
  স্বাক্ষরের ছবি আপলোড করুন)", "Size between 10KB and 30KB (Dimension 350px W X 90px H) (9.2 cm
  Width X 2.4cm Height )".
- **Signature note** (ASPX 1653): "Please check whether uploaded signature matches with your name
  entered during filling up the application."
- **W, warning** (JS 7544-7547): "Please upload your recent passport-size photograph which should be
  captured within the last three months from the date of your submission of the application.The
  Board will match your uploaded photograph with photographs those Will be taken at different stages
  of the process of Recruitment.If any dissimilarity is found with any one of the photographs, the
  candidature may be rejected."
- **P, photo rules** (ASPX 2440-2464): "Check how your uploaded photo should look. (Below images are
  samples only)"; "Your photo should contain the following primary requirement in order to avoid
  probable rejection at any stage:-"; "Recent photo facing forward and looking straight into the
  camera"; "Without anything covering the face"; "In clear contrast to the background"; "Without a
  head covering"; "With eyes open, visible and free from reflection or glare from glasses"; "With
  your eyes not covered by sunglasses, tinted glasses, glass frames or lock of hair"; "Without any
  'red eye' and without any shadows in the picture"; "With a normal expression".
- **S, signature rules** (ASPX 2474-2491): "How to Sign in long hand. (Below images are samples
  only)"; "Please maintain the below point while uploading the signature (Full Signature in Long
  hand.):-"; "Full name of the candidate as mentioned by him/her in the point Applicant's Name to be
  written in long hand."; "e.g. a) Applicant's Name : ABC DEF Signature - Abc Def"; "e.g. b)
  Applicant's Name : MD. ABC DEF Signature - Md. Abc Def".
- **Photo caution** (ASPX 2389): "Caution: Please check that your photo is well fitted within the
  white box earmarked for uploading else rescan and re-upload your photograph and maintain the
  proportion (Width: 138 px X Height: 177 px or Width: 3.5 cm x Height: 4.5 cm)".
- **Signature caution** (ASPX 2393): "Caution: Please check that your signature is well fitted
  within the white box(no tail of letters like y,g,p etc and headers of letters like T,E,B, P etc
  gets trimmed while cropping ) else rescan and re-upload your signature and maintain the proportion
  Size between 10KB and 30KB (Width: 350 px X Height: 90 px or Width: 9.2 cm x Height: 2.4 cm)".
- **Declarations** (ASPX 2335, 2345): "I have seen the link how the photo should look like and have
  uploaded and cropped accordingly"; "I have seen the link how to Sign and have uploaded and cropped
  accordingly". The checkbox is enabled only after the candidate opened the samples (JS 5976, 5986).
- **Crop window** (ASPX 2149-2206, 2386): Move, Crop, Zoom in, Zoom out, Rotate left, Rotate right,
  Clear, Reset, a live preview; "Applicant Name : <NAME>".

### 9.2 Legacy fields that the new system does not ask

The placement rule: data about the person that does not change between drives goes into the
**profile** (R1-12 model). Data that is asked for a drive, or that changes with time, goes into the
**drive configuration** (`rules.form.fields`) of each drive that asks it.

| Legacy field (ASPX)                                                                                                                       | Drives                  | New place                                                                                                                                                                                                        | Type                          |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 2a. Confirm state of permanent residence (266); must equal item 2                                                                         | all                     | Profile, address section: a second pick list "Confirm state of permanent residence" next to the state of permanent residence; the profile save refuses a value that is not equal (error code `confirm_mismatch`) | pick list                     |
| 4. Marital status (375), required                                                                                                         | all                     | Profile, personal section, required (D5)                                                                                                                                                                         | pick list: Unmarried, Married |
| 8. Husband's name in full (498), optional                                                                                                 | all                     | Profile, personal section, shown when married                                                                                                                                                                    | text, 45                      |
| 5. Name "(As per Matriculation Certificate)" (427)                                                                                        | all                     | Profile: the hint "As in your Madhyamik certificate" under the name                                                                                                                                              | help text only                |
| 13a. Education table: Board / Council / University, **Percentage of marks, Grade** for Class X, HS, Graduation, Post graduation (740-852) | all                     | Profile, education section: each qualification that the candidate enters gets "Percentage of marks" (0-100, 2 decimals) or "Grade" (text, 10); 1 of the 2 is required for each (D5)                              | number / text                 |
| 13. Minimum qualification tick (728)                                                                                                      | 32, 34 (33: graduation) | Not a field: the eligibility check of the drive already tests the qualification                                                                                                                                  | —                             |
| 14b. MSP area and discipline (856-871)                                                                                                    | 32, 34                  | Drive form: 2 `pick_list` fields shown when `msp` is Yes. The option lists come from the legacy master tables (`r1-10-extract`)                                                                                  | `pick_list`                   |
| 15. Community: Rajbansi, Garwali, Gorkha (916), optional                                                                                  | all                     | Profile, personal section                                                                                                                                                                                        | pick list, optional           |
| 20. Religion (1253), optional in the legacy form                                                                                          | all                     | Profile, personal section, optional                                                                                                                                                                              | pick list + "Other" text (30) |
| 21-22. Exempted category and the Registration and NCO no. of the labour department (1270-1295)                                            | 32, 34                  | Drive form: the existing `nco` yes/no plus a `text` field "Registration and NCO no.", shown and required when `nco` is Yes                                                                                       | `text`, 30                    |
| 23a-b. Employed in a government organisation; name of the organisation (1327-1348)                                                        | all                     | Drive form: `yes_no` + `text` (200), shown when Yes                                                                                                                                                              | `yes_no`, `text`              |
| 24. Criminal investigation involving moral turpitude (1414)                                                                               | all                     | Drive form: `yes_no`, required. R1-16 uses the answer for declaration (d)                                                                                                                                        | `yes_no`                      |
| 27. Place (1735)                                                                                                                          | all                     | R1-16 (declaration step)                                                                                                                                                                                         | —                             |
| 28. Declaration (a)-(e), (f) for 33 (AF 147-171)                                                                                          | all                     | R1-16                                                                                                                                                                                                            | —                             |
| Preview checklist (JS 9277)                                                                                                               | all                     | R1-16                                                                                                                                                                                                            | —                             |

The WBP SI fields (post option, departmental employee, Paper-III language, previous attempts,
transgender declaration) are already in `drives/wbp_si_2024/v1.json`.

### 9.3 Notes under fields (field `help` of the drive configuration)

These legacy notes go into the `help` text of the field in the drive files of 2024:

- Gender: "Should be selected correctly else candidature will be cancelled at any time during the
  process of recruitment" (ASPX 327).
- Category: "[Certificate issued by Govt. of West Bengal only;]", Bengali "(জাতি, পশ্চিমবঙ্গ সরকারের
  প্রদেয় সংসাপত্র অনুযায়ী - অন্যথা 'ইউ আর' সিলেক্ট করুন)" (ASPX 574-585).
- Paper-III language (33): "NB : Please choose the option carefully. No change will be allowed
  later." (ASPX 1250).
- Mobile "(For SMS Alert)" and e-mail "(For E-Mail Alert)": in the profile contact section.

### 9.4 Drive files and option lists

- No change to the configuration format. The state confirmation is a profile field (9.2).
- The 3 drive files of 2024 (`kp_cons_2024`, `wbp_cons_2024`, `wbp_si_2024`) get a **new
  version** (`v2.json` with its candidate file), with the fields and help texts of 9.2 and 9.3.
  Version 1 stays unchanged (published versions do not change). `kp_si_2023` stays at v1: its
  legacy form was not compared.
- The local test drives (`test_cons_2026`, `test_docs_2026`) are not in the repo. The lead agent
  adds the same fields to them on the owner PC for the owner walk-through. Only `test_docs_2026`
  has documents, so the document table of 8.6 shows there.
- **Option lists.** The legacy form loads the lists of religion, community, MSP area and MSP
  discipline from database tables, not from the page. The lead agent reads these lookup tables with
  the read-only login and adds the codes and English names to this section before R1-61 starts. The
  Bengali names come with the translation review. A build session does not invent a code.

#### 9.4.1 The option lists (lead extract and owner answers of 2026-12-16)

The lead agent read the lookup tables of the 3 drive databases of 2024 (ExamID 32, 33, 34) with
the read-only login. The code is a stable text code. The legacy id is only in the mapping column.
The Bengali name is the English name until the translation review.

**Religion** (profile, personal section, optional; legacy `MST_Religion`, the same 8 rows for
32, 33 and 34). The order is the order of the list on the screen.

| Code           | English name | Legacy id |
| -------------- | ------------ | --------- |
| `hinduism`     | Hinduism     | 2         |
| `islam`        | Islam        | 3         |
| `christianity` | Christianity | 4         |
| `sikhism`      | Sikhism      | 5         |
| `jainism`      | Jainism      | 6         |
| `buddhism`     | Buddhism     | 7         |
| `jewish`       | Jewish       | 8         |
| `other`        | Others       | 1         |

When the code is `other`, the profile asks "Religion (other)": text, at most 30 characters,
required with `other` and empty with any other code.

**Changed by R1-141 (owner decision of 2026-12-28):** the profile form does not ask the community. A
drive that needs it asks it in its own form. The text below is the state before R1-141.

**Community** (profile, personal section, optional; legacy `MST_SubCaste`, the same rows for 32,
33 and 34).

| Code       | English name | Legacy id | Allowed categories |
| ---------- | ------------ | --------- | ------------------ |
| `rajbansi` | Rajbansi     | 1         | SC only            |
| `garwali`  | Garwali      | 2         | all                |
| `gorkha`   | Gorkha       | 3         | all                |

The legacy database allows Rajbansi only with the caste SC, in every state. The owner keeps this
rule (2026-12-16): the profile save refuses `rajbansi` when the category is not `SC`, with a field
error on the community (error code `community_category`). A save that changes the category away
from `SC` while the community is `rajbansi` gets the same error, so the candidate clears the
community first.

**MSP area and MSP discipline** (drive form, 2 `pick_list` fields shown and required when `msp`
is Yes; only in `v2` of `kp_cons_2024` and `wbp_cons_2024`). The legacy lists of 32 and 34 are
the same. In 33 (`wbp_si_2024`) each row has `Allowed = 'N'`, so its `v2` gets no MSP field.

| Area code          | English name                                  | Legacy id |
| ------------------ | --------------------------------------------- | --------- |
| `international`    | International competition                     | 1         |
| `national`         | National competition                          | 2         |
| `inter_university` | Inter-university tournament                   | 3         |
| `school_games`     | National sports or games for school education | 4         |

| Discipline code  | English name                                 | Legacy id |
| ---------------- | -------------------------------------------- | --------- |
| `athletics`      | Athletics (including track and field events) | 1         |
| `badminton`      | Badminton                                    | 2         |
| `basketball`     | Basketball                                   | 3         |
| `boxing`         | Boxing                                       | 4         |
| `cricket`        | Cricket                                      | 5         |
| `cycling`        | Cycling                                      | 6         |
| `football`       | Football                                     | 7         |
| `gymnastics`     | Gymnastics                                   | 8         |
| `hockey`         | Hockey                                       | 9         |
| `judo`           | Judo                                         | 10        |
| `kabaddi`        | Kabaddi                                      | 11        |
| `kho_kho`        | Kho-kho                                      | 12        |
| `rifle_shooting` | Rifle shooting                               | 13        |
| `swimming`       | Swimming                                     | 14        |
| `table_tennis`   | Table tennis                                 | 15        |
| `tennis`         | Tennis                                       | 16        |
| `volleyball`     | Volleyball                                   | 17        |
| `weightlifting`  | Weightlifting                                | 18        |
| `wrestling`      | Wrestling                                    | 19        |

The legacy form also links a certificate form (Form1.pdf to Form4.pdf) to each area. These forms
are not in R1-61.

## 10. Effect on R1-16 and later items

- R1-16 (preview, declarations, submit) builds its step in layout A and includes: the preview
  checklist of the legacy form (every item must be ticked), "Place", the declaration (a)-(e) / (f)
  for each drive with the "have / have not" wording from the criminal-investigation answer, and the
  2 stored upload declarations (8.7).
- R1-17 (PDF) prints the photo and the signature at 3.5 × 4.5 cm and 9.2 × 2.4 cm.
- R1-23 (My applications) and the admit card screens use the frame of 6.1.

## 11. Roadmap items

New rows in M3 (candidate application). Each is a separate cloud build session and PR.

| ID    | Item                                                                                                                                                                                                                                                                                                           | Depends on                        |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| R1-58 | Compact UI foundation (layout A): density tokens for the portal only, 56 px header with the 16 px wave band, compact footer, page width 1320 px, responsive field grid with spans, side column, application strip and horizontal stepper components in `packages/ui`; design-system docs updated for D1 and D2 | R1-38                             |
| R1-59 | Application form in layout A: steps 1 to 3 and the start page on the R1-58 components; defects W3 to W6                                                                                                                                                                                                        | R1-58, R1-14                      |
| R1-60 | Upload step with the legacy content: cards 8.1-8.2, warning 8.3, rules and samples window 8.4, crop additions 8.5, document table with "Download" 8.6, stored declarations 8.7, 4 sample SVGs 8.8                                                                                                              | R1-59, R1-15                      |
| R1-61 | Legacy fields: profile additions (marital status, husband's name, religion, community, marks or grade, name hint, state confirmation) with the D5 rule, `v2` of the 3 drive files of 2024 with the fields and help texts of 9.2-9.3                                                                            | R1-12, R1-10, option lists of 9.4 |
| R1-62 | Other candidate screens in layout A: advertisements, profile, account screens, dashboard frame (6.5); defects W7 and W8                                                                                                                                                                                        | R1-58                             |
| R1-63 | Live photo capture: `photo.source` switch in the drive file and the drive-config check, switch shown in the admin console, capture screen, consent notice, "Continue on your phone" with the one-time code (8.9)                                                                                               | R1-60, R1-15                      |
| R1-64 | DigiLocker photo, liveness and face match: fetch the DigiLocker photo at the DigiLocker check, liveness at capture, match with the live photo, "photo mismatch" flag with the score for staff review (D9). `blocked`: DigiLocker approval of the client and the choice of the face-check service or model      | R1-63, DigiLocker integration     |

R1-61 can run at the same time as R1-58. R1-59 renders the new drive fields after R1-61 merges;
before that it renders the fields of v1.

## 12. Left to the builder

- Token and class names, component names and the split of components, if they follow the
  conventions of `packages/ui`.
- The exact Bengali translations (a translator or the owner reviews them in the PR).
- The readable "Needed because" text of a document: from the `requiredIf` condition with the field
  labels, or a new optional `reason` text on the document in the drive file. The builder of R1-60
  chooses and writes the choice in the PR.
- How the portal-only token scope is made (a class on the portal root or a portal token file).

## 13. Calls made by the lead agent (for the owner to check)

1. **"Download" in place of "View"** for a document (8.6): no change to the R1-15 API contract.
2. **The state confirmation is a profile field**, not a drive field: the state is a profile value,
   and only the profile can correct it.
3. **The compact tokens are for the portal only**; the console does not change.
4. **Only the 3 drive files of 2024 get v2**; `kp_si_2023` stays at v1.
5. **The legacy texts are rewritten in plain English** (meaning unchanged). The exact texts stay in
   section 9.1 for the review.
6. **Placement of the legacy fields** (profile or drive form) follows the rule of 9.2.
7. **The minimum-qualification tick is not added**: the eligibility check already tests it.
8. **Body text 14 px on a desktop** (16 px today). The text-size control can make it larger.
9. **Religion stays optional** and marital status is required, as in the legacy form.
10. **The live-photo switch is a key of the drive file** (`uploads.photo.source`), so it goes
    through the version and 2-person publish flow like every other drive setting.
11. **The safeguards of the QR flow** (8.9): desktop confirmation of the phone photo, record of the
    capture device for staff, at most 5 codes in 1 hour.
12. **The phone page needs no log-in**: the one-time code of 10 minutes is the only key, and the page
    can only add a live photo to that one draft.
13. **Consent notice before the camera**, because the live photo is used for identity checks and
    later for face match (Digital Personal Data Protection Act 2023).
