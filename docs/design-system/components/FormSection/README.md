One numbered part of the application form on a `surface` panel, opened by a Kantha stitch: the unit the stepper counts.

## What you provide

- `title` — the step's name exactly as the stepper writes it: "Address". No number before it: the stepper above already says which step this is.
- `description` (optional) — one line on what this part needs.
- The fields, in the order they appear on the candidate's documents.
- Optional `subsection`s (`h3`) inside: "Permanent address", "Address for communication".

## Rules

- Panel: `surface`, `border-card` `line`, `radius-card`, `space-6` padding, `shadow-sm`, `space-8` between panels. Below 600px the panel goes edge to edge with `space-4` padding and no side borders.
- Head: the title in `h2`, its description in `small` `ink-muted`. Then the `rb-stitch` divider: `stitch-weight` running stitch in `stitch`, `stitch-dash` on, `stitch-gap` off. This stitch is the one ornament in the form; never add another.
- Under the stitch, one line: "Fields marked * are required." in `small` `ink-muted`, so the star is explained in words before the first field.
- One column of fields at `form-max`. Put two fields on one row only when they are parts of one answer (first and last name, height and chest).
- End each section with the `Button` action row: "Save and continue" (primary), "Back" (secondary), "Save as draft" (tertiary). Save on every "continue" so nothing is lost if the network drops.
- Under the actions, one status line (`rb-form-status`, `role="status"`) that says what happened: "Saving…", then "Draft saved at 5:42 pm", or "Could not save. Check your connection; your answers are still here." It is the only place save feedback appears: no toasts.
