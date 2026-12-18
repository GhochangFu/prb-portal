// R1-22, owner answer Q13 (b) of 2026-12-18: version 2 of a template is its version 1 plus the
// block of the line "Edited on <date>" (the list `edited` of the model). The block renders nothing
// with no value `edited`, so the HTML of version 2 for the PDF of the submit is the HTML of
// version 1.

/** The HTML with `block` put before `anchor`. Throws Error('edited_block_anchor') when the anchor
 * is not exactly 1 time in the HTML (a check at the load of the library). */
export function withEditedBlock(html: string, anchor: string, block: string): string {
  const at = html.indexOf(anchor);
  if (at < 0 || html.includes(anchor, at + 1)) throw new Error('edited_block_anchor');
  return html.slice(0, at) + block + html.slice(at);
}
