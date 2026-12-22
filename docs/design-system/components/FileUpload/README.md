The upload zone for the candidate's photograph, signature and certificates, with the Board's file rules in plain view and a preview once uploaded.

## What you provide

- `title` — "Photograph", "Signature", "OBC-A certificate".
- `spec` — the rules from the advertisement as a short list: format, size range, dimensions, background.
- `kind` — `photo` (96 × 124 preview), `signature` (160 × 64 preview) or `document` (file name and size only).
- The state: `empty`, `dragover`, `uploading` (with a `rb-progress` bar and percentage), `done`, `error`.

## Rules

- With no file, a `border-control` dashed `primary-text` box on `primary-soft`, `radius-control`: the missing document is easy to see. Drag-over adds an inner `primary-text` line of 3px; done turns the box solid `line` on `surface` with `shadow-raised`; error turns it solid `danger` on `danger-soft` and shows the message under the title. A row of the documents table with no file has the same dashed box.
- The real control is a visually plain `input type="file"` behind a secondary button "Choose photo"; the whole zone also accepts a drop. Set `accept` to the allowed types.
- Check size and type in the browser before uploading, and say the exact problem: "This photo is 84 KB. Upload a photo between 20 KB and 50 KB".
- When done, show the preview, the file name and size, and two actions: "Replace" (secondary, small) and "Remove" (tertiary).
- Never crop or compress silently. If the portal offers a crop tool, it opens in a `Modal` and the candidate confirms the result.
- The High contrast theme keeps the earlier plain box: no gradient, no shadow.
