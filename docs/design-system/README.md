The WBPRB Candidate Portal is where people apply to join West Bengal Police: they register once, keep a profile, apply to an advertised post (Constable, Lady Constable, Sub-Inspector, Excise Constable and others), upload a photo and signature, pay the fee, download admit cards and follow each stage to the final merit list. Many candidates use a phone on a slow connection, read English as a second language, and fill this form once in their life. The interface is a public office counter, not a marketing site: calm, plain, exact, and the same for everyone.

The visual language is **Swiss Design** (Design Style Atlas #13) for structure — a strict grid, left-aligned single columns, small square corners, one confident sans — with one Bengal detail from **Kantha** (#114): the running stitch. The stitch marks progress and completion (the application stepper, the recruitment stages, the acknowledgement slip) and opens each form section. It is the only ornament. Everything else stays quiet.

## Voice and content

- Write for a candidate filling an official form, possibly for the first time. Plain words, short sentences, sentence case everywhere — headings, buttons, labels. No ALL-CAPS labels. Capitals only where the document itself uses them: candidate names as printed on the admit card ("ANANYA MONDAL") and the word SUBMITTED on the seal.
- Speak to the candidate as "you"; the Board is "the Board" or "we" in system messages ("We will send an SMS").
- Buttons say exactly what happens: "Save and continue", "Pay ₹170 fee", "Submit application", "Download admit card". The same action has the same words from button to confirmation ("Submit application" → "Application submitted").
- Errors say what to do, with the rule: "Upload a photo between 20 KB and 50 KB", "You must be between 18 and 30 on 1 January 2027". Errors never apologise and never say "Invalid input".
- Hints point to the candidate's own documents: "As written in your Madhyamik admit card".
- Dates are written out: 15 January 2027 (15 Jan 2027 in tables). Times are 12-hour with am/pm: 11:59 pm. Money is ₹ with Indian grouping: ₹1,20,000. Heights in cm, chest in cm.
- Expand every acronym once per page: Physical Measurement Test (PMT), Physical Efficiency Test (PET), Other Backward Classes (OBC-A).
- No emoji, no exclamation marks, no "Oops", no blinking "New" GIFs. "New" is a word in `danger-text`.
- The interface comes in English, বাংলা and हिन्दी. Translate whole screens, never mix languages inside one sentence. Proper nouns of posts and stages follow the advertisement's wording in that language.
- Example figures in the previews (vacancies, fees, heights, dates) are illustrative. Use the figures the Board notifies in each advertisement.

## Colour

- The page ground is `canvas`; every card, form panel, table and modal sits on `surface` with a `border-card` `line` border. Borders separate; shadows only lift (`shadow-sm` on cards, `shadow-lg` on modals and the language menu).
- The palette is **Orange and navy** (owner decisions of 2026-12-22, `OWNER-DECISIONS.md`): Orange `#b5440c`, Navy `#13203b`. Light has a cool grey `canvas` (`#e9edf3`) with white cards; Dark has navy grounds (`#0f192c`, cards `#1a2640`). `info` is a blue of the same family as the navy. The High contrast theme does not use the palette.
- `primary` (orange, `#b5440c`) is the one action colour: the primary button, the menu bar, checked controls and the sewn stitch, in Light and Dark. White on `primary` is `on-primary` (5.5:1). Links use `primary-text`, a darker orange in Light and a lighter one in Dark. `primary-hi` and `primary-lo` are the 2 ends of the button gradient; `primary-edge` is its edge.
- `brand-deep` (navy) is the government band: the header row and the footer of the portal, and the utility bar and the footer of the console, with `on-brand-deep` and `on-brand-deep-muted` text. `brand-deep-raised`, `brand-deep-hover` and `brand-deep-line` are for the controls on it.
- `marigold` is the highlight thread. It appears in three places only: the ring around the current step, the inner ring of the seal and the deadline strip (`marigold-soft` with `marigold-text`). High contrast also has it under the current nav link. It never carries text itself.
- Text is `ink`; secondary text is `ink-muted`; disabled text is `ink-disabled` on `surface-sunken`, always with a reason nearby.
- Status has five tones — `success`, `warning`, `danger`, `info`, `neutral` — each with a solid mark colour, a `-soft` ground, a `-line` border and a `-text` colour that reads at 4.5:1 on its own ground and on `surface`. `brand` (orange) is a sixth badge tone for "Admit card issued". Every status is a word in a tinted chip; colour only repeats it, and no status carries a decorative dot.
- Required fields carry `required-mark` (an alias of `danger-text`).
- Three themes: **Light** (default), **Dark**, and **High contrast** (the GIGW contrast option: black ground, white text, yellow `primary`, cyan `focus-ring`, every text pair 7:1 or better, borders in white). The theme toggle in the utility bar switches `data-theme` on `html` between `light` and `contrast`; Dark follows `prefers-color-scheme` only if the Board wants it.
- Every text pair named in a token's usage note has been measured: 4.5:1 or better in Light and Dark, 7:1 or better in High contrast; control borders, the focus ring and status marks 3:1 or better.

## Typography

One family, **Public Sans** (400, 600, 700, 800), built for government forms: open shapes, clear numerals that do not confuse 1, l and I. Bengali and Hindi fall back to **Noto Sans Bengali** and **Noto Sans Devanagari** inside the same stack (`font-sans`), so a mixed name or address renders in the right script. **JetBrains Mono** 500/600 (`font-mono`) is used only for identifiers a candidate must copy exactly: application, registration and roll numbers, transaction IDs and OTP digits.

Load them with `https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;600;700;800&family=JetBrains+Mono:wght@500;600&family=Noto+Sans+Bengali:wght@400;700&family=Noto+Sans+Devanagari:wght@400;700&display=swap`.

- `body` (16/24) is the default and the size of every input value; never set a form control below 16px.
- `brand-name` (20/24 800) for the Board's name beside the logo; `label` (16/24 600) for field labels and `h4` (17/24 600) for legends; `small` (14/20) for hints, captions and tables; `micro` (12/16) only for step counters.
- One `h1` per page in `PageHeader`; `h2` for form sections; `h3` inside them and for card titles. `display` (44/48 800) appears once, on the public landing page.
- In বাংলা and हिन्दी use `body-bn` / `body-hi` (17/28) and `h2-bn`: the scripts need one step more size and looser leading.
- Numbers are `tabular-nums` everywhere (`rb-root` sets it).
- `bundle.css` sets every font size and line height in rem (1rem = 16px at the default size), so the utility bar's text-size control scales all text by setting `html { font-size: 90% | 100% | 120% }`. Write new component type in rem too.
- Instructions and notices hold to `measure` (68ch).

## Spacing and layout

- A 4px base: `space-1` 4 … `space-16` 64. Field to field `space-6`; label to input `space-2`; section to section `space-8`; card padding `space-6` (`space-4` on phones).
- The application form is one left-aligned column at `form-max` (760px). Put two fields on one row only when they are parts of one answer. Size each input to its answer: `field-w-xs` for day, month, height; `field-w-sm` for year, PIN, mobile; `field-w-md` for names. Full width only for addresses.
- Dashboard and listings use `container-max` (1200px) with a card grid of `minmax(320px, 1fr)` and `space-6` gaps.
- Controls are `control-h` (48px) tall, a full touch target; `control-h-sm` (40px) inside cards and tables. In the candidate portal a field and a button are 38px on a desktop and at least 44px on a phone (owner decision O3 of 2026-12-22).
- Radii are small and few: `radius-control` 6px for controls, `radius-base` 4px for notices, `radius-card` 8px for cards and modals, `radius-sm` 2px for checkboxes, `radius-full` for badges, radios, step markers and the seal. Bands (utility bar, header, footer) are square.
- The console shell: `utility-bar-h` 36, `header-h` 72, the page, the footer. The portal shell: a navy row of 56px, an orange menu bar of 38px, the page, the footer.
- The console header (`rb-header`) is `surface` with a 4px line in `primary` at its bottom edge. The portal header is the navy row and the orange menu bar; the current page is a light tab in the bar. No header has a wave or another decoration. High contrast has a plain header with a `line` border (GIGW). On phones the stepper and header may stick at `z-header`.

## The stitch

- `rb-stitch` is a `stitch-weight` (3px) running stitch: `stitch-dash` (10px) of `stitch`, `stitch-gap` (6px) of nothing.
- Sewn (`stitch`, orange) means done; a 1px dotted `stitch-pending` thread means not yet. The stepper, the stage timeline and the slip's frame all speak this one rule.
- Where it appears: under each form section's title, between step markers, between done stages, around the acknowledgement slip, and around the seal. Never as a card border, a page divider in prose, or a background pattern.

## States

- **Browser surfaces:** `rb-root` sets `caret-color` and `accent-color` to `primary-text`, and text selection to `primary` with `on-primary` text, in every theme.
- **Focus:** a `focus-width` (3px) solid `focus-ring` outline with a 2px offset on every interactive element (no offset on inputs, which also take a border in the ring colour). On `brand-deep` bands use `focus-ring-inverse`. The ring is blue in Light and Dark and white on navy and orange grounds. Never remove it.
- **Hover:** inputs and choices take a `primary-text` border; primary buttons go to `primary-hover`; secondary buttons take a darker gradient (`surface` to `surface-hover`); menu items take `surface-hover`. Only interactive things react to hover: never a table row, card or badge that does nothing. Transitions are 150 ms, on colour only; a button also has 150 ms on its shadow and its press movement. Reduced motion turns them off.
- **Error:** a `danger` input border at `border-control` (2px; the normal border is `border-card`, 1px) on `danger-soft`, with 1px less padding so that nothing moves, the message with its alert icon in bold `danger-text` directly under the input, and the `ErrorSummary` at the top of the section with links to each field. No one-sided bars anywhere in the system, on fields, cards or notices.
- **Raised and inset:** a button is raised (a light gradient and `shadow-raised`-type shadows), a text box is inset, a list is raised with an orange arrow block, and a radio button or a checkbox is in a full-row button. High contrast and forced colours have no gradient and no shadow.
- **Pressed:** a button goes down 2px and loses its raised shadow while pressed.
- **Correct:** a green edge, a check mark and a text, only for a value that the server or a field rule confirmed.
- **Locked:** a dashed edge and a lock.
- **Disabled:** `surface-sunken` with `ink-disabled` text and a dashed `line-strong` border, and a hint that says why. Prefer leaving an action enabled and explaining the problem when pressed.
- **Busy:** `aria-busy="true"`, the `rb-spinner` and a changed label ("Submitting…").
- **Saved:** every "Save and continue" saves a draft and says so in the section's one status line (`rb-form-status`). A `success` notice confirms only actions the candidate would doubt (payment, submission, upload), and only after the server has answered.
- **Containment:** one layer. Never a bordered or tinted box inside a card or panel; inside one, use a plain line (`rb-inline-warning`) or a block over a `line-soft` rule.
- **Empty:** `EmptyState` says what will appear and when.
- **Loading:** `rb-skeleton` blocks (`surface-sunken`, `radius-base`, a slow pulse) in the shape of the content; no full-page spinners.
- **Reduced motion:** under `prefers-reduced-motion: reduce` all transitions and the spinner stop.

## Iconography

- No icon set came with the brief. The previews use 24-unit stroke icons drawn at 20px with a 2px round stroke and `currentColor` (check, alert, info, upload, download, close, calendar, clock, file, user, printer, pen), matching the **Lucide** set. In the product, use Lucide (ISC licence) pinned to `lucide-static@0.460.0`, and only these twelve unless a new one is needed.
- An icon never stands alone for an action: it sits before a text label. The only icon-only control is the modal close button, with `aria-label="Close"`.

## Logo

- The Board's logo is `assets/Logos/wbprb-logo.png`: the round mark with the red ring reading WEST BENGAL, the navy ribbon reading POLICE RECRUITMENT BOARD, and the West Bengal Police badge with WBPRB at the centre. It is a 200 × 188 px PNG with a transparent background, taken from prb.wb.gov.in.
- Its own colours are red (#f50c1d) and navy (#0e1539). They belong to the mark only: never recolour it, never take them into the interface (the interface's red is `danger`, its blue is `primary`).
- Always set it on `logo-plate` (white) inside `rb-logo-plate`, in every theme: the navy ribbon disappears on dark grounds. Keep `space-2` clear around the plate.
- Sizes: 48px high in the header (`rb-logo`), 40px on the acknowledgement slip and admit card (`rb-logo-sm`). Never smaller than 32px, where WBPRB stops being readable, and never larger than 96px on screen: the file has no more detail than that.
- Beside the logo, set the Board's name in type: "West Bengal Police Recruitment Board" (20/24 800) over "পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ" (`font-bn`, `ink-muted`). Confirm the Bengali name with the Board.
- Ask the Board for an SVG or a PNG at least 800px tall before using the logo in print, on a landing-page hero or on anything larger than 96px.
- The portal's Kantha seal on the acknowledgement slip is the portal's own mark. Never put the logo inside it, and never stretch, crop, outline, shadow or animate the logo.

## Components

Shell: `PortalShell`, `PageHeader`. Actions: `Button`. Forms: `TextField`, `SelectField`, `ChoiceGroup`, `DateOfBirth`, `OtpInput`, `FileUpload`, `FormSection`, `ErrorSummary`. Application: `ApplicationStepper`, `ReviewList`, `Declaration`, `AcknowledgementSlip`. Dashboard: `VacancyCard`, `ApplicationCard`, `StatusBadge`, `RecruitmentStages`, `DataTable`. Feedback: `Notice`, `Modal`, `EmptyState`.

They are HTML and CSS recipes: the `rb-*` classes in `components/bundle.css`, written against the tokens. Wrap the page in `class="rb-root"`, load the tokens CSS, then `bundle.css`, then the fonts. Each component's README says what you provide and the rules; its preview is the reference markup. There is no JavaScript bundle; behaviour (OTP focus moves, upload checks, dialogs) is the product's own code.

Further sections: **Application form** (the flow and field rules) and **Accessibility** (WCAG 2.1 AA, GIGW).
