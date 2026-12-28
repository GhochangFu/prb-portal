// R1-88 (planner decision P5): version 3 of application_pdf_legacy is its version 2 without the 7
// drive blocks of R1-76 (EWS, service, MSP, MSP dates, exempted category, government employment,
// criminal case), plus the block of the lines. Each block is found by its exact text, so a change
// of version 2 that moves a block fails at the load of the library and not in a PDF.

/** The place of `text` in the HTML. Throws Error('lines_block_anchor') when the text is not
 * exactly 1 time in the HTML (a check at the load of the library). */
function onlyPlaceOf(html: string, text: string): number {
  const at = html.indexOf(text);
  if (at < 0 || html.includes(text, at + 1)) throw new Error('lines_block_anchor');
  return at;
}

/** The HTML without `block`. Throws Error('lines_block_anchor') (see onlyPlaceOf). */
export function withoutBlock(html: string, block: string): string {
  const at = onlyPlaceOf(html, block);
  return html.slice(0, at) + html.slice(at + block.length);
}

/** The HTML with `next` in the place of `block` (R1-142). Throws Error('lines_block_anchor') (see
 * onlyPlaceOf). */
export function withBlockReplaced(html: string, block: string, next: string): string {
  const at = onlyPlaceOf(html, block);
  return html.slice(0, at) + next + html.slice(at + block.length);
}

/** The HTML with `block` put before `anchor`. Throws Error('lines_block_anchor') (see
 * onlyPlaceOf). */
export function withLinesBlock(html: string, anchor: string, block: string): string {
  const at = onlyPlaceOf(html, anchor);
  return html.slice(0, at) + block + html.slice(at);
}
