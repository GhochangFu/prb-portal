# Accessibility

The portal must work for every eligible candidate, on any phone, in English, বাংলা or हिन्दी. It follows WCAG 2.1 AA and the Guidelines for Indian Government Websites (GIGW).

## What every page has

- "Skip to main content" as the first focusable element, in the utility bar.
- Text size controls `A-` `A` `A+` (90%, 100%, 120% on `html`). They work because all type in `bundle.css` is in rem; keep it that way. Layouts reflow, and nothing is cut off at 200% zoom or at 320px width.
- The contrast switch: Standard and High contrast (`data-theme="contrast"`). The choice and the text size are remembered for the session.
- The language switch with each language named in its own script, `lang` set on the page and on any phrase in another language.
- One `h1`, headings in order, landmarks (`header`, `nav`, `main`, `footer`), and a page `<title>` that starts with the step: "Address – Apply for Constable – WBPRB".

## Colour and contrast

- Light and Dark: every text pair 4.5:1 or better (3:1 at 24px+ or bold 19px+); control borders, the focus ring, status dots and the sewn stitch 3:1 or better.
- High contrast: every text pair 7:1 or better; surfaces and controls set apart by white borders, not shade; no shadows.
- Status is always a word. The stepper and stage timeline carry state in text ("Completed:", `aria-current="step"`) as well as colour and stitch.

## Forms

- Every input has a visible `label`; groups use `fieldset` and `legend`; hints and errors are tied to inputs with `aria-describedby`; invalid inputs carry `aria-invalid="true"`.
- The stepper's step names stay in the page for screen readers on phones, where they are hidden visually; done steps are real links with a visible focus ring.
- The `ErrorSummary` takes focus and is announced; each error links to its field.
- `autocomplete` on personal fields (`name`, `bday-day`, `tel-national`, `postal-code`, `one-time-code`) so phones can fill them.
- No time limit shorter than 20 minutes on a step without a warning and a way to extend it.
- Uploads accept a tap on the button as well as a drop; their progress is a `progressbar` with a label.

## Interaction

- Everything works with a keyboard alone in a logical order; the focus ring (`focus-ring`, 3px, 2px offset) is always visible.
- Touch targets are at least `control-h-sm` (40px), 48px for form controls and primary actions. The utility bar's small controls (A-, A, A+, contrast, language) are 32 × 32px, inside the WCAG 2.2 minimum of 24px.

> **Portal (owner answer OQ2 of 2026-12-14):** in the candidate portal, inputs in the layout-A components are 32 px high on a desktop, the header bar controls are at least 28 × 28 px (WCAG 2.2 minimum 24 px), and phone touch targets are at least 44 × 44 px. See `OWNER-DECISIONS.md`.

> **Portal (owner decision of 2026-12-22, R1-96):** fields and buttons are 38 px high on a desktop. This replaces the 32 px of the note above. The 28 px, the 24 px and the 44 px stay. The console keeps 48 px. See `OWNER-DECISIONS.md`.

- Required fields carry the `required` attribute; the visible `*` is `aria-hidden` so it is not read as "star".
- Dialogs use the native `dialog`, trap focus, close on Escape and return focus.
- `prefers-reduced-motion` stops transitions and the spinner.

## Documents

- Advertisements, admit cards and the acknowledgement are tagged PDFs with real text, not scanned images. Each link says the format and size.
- The acknowledgement and admit card print in black and white without losing meaning.
