A dialog that asks the candidate to confirm an action that cannot be undone: withdraw an application, submit, discard changes.

## What you provide

- `title` — the question: "Withdraw your application?"
- `body` — what will happen, in one or two sentences.
- Two actions: the action itself, named ("Withdraw application"), and "Keep application" or "Cancel".

## Rules

- `rb-modal` on an `overlay` scrim, centred, max 520px, `radius-card`, `shadow-lg`, `border-card` `line`.
- Use the native `dialog` element with `showModal()`, `aria-labelledby` on the title; focus goes to the safe action; Escape and the close button cancel; focus returns to the button that opened it.
- A destructive action uses the danger button; the safe action is primary only when the dialog is not destructive.
- Never use a modal for information the candidate needs to read later (instructions, notices): put it on the page.
