// R1-88 (planner decision P5): version 3 of application_pdf_legacy is its version 2 without the 7
// drive blocks of R1-76 (EWS, service, MSP, MSP dates, exempted category, government employment,
// criminal case). Each block is removed by its exact text, so a change of version 2 that moves a
// block fails at the load of the library and not in a PDF.

/** The HTML without `block`. Throws Error('lines_block_anchor') when the block is not exactly 1
 * time in the HTML (a check at the load of the library). */
export function withoutBlock(html: string, block: string): string {
  const at = html.indexOf(block);
  if (at < 0 || html.includes(block, at + 1)) throw new Error('lines_block_anchor');
  return html.slice(0, at) + html.slice(at + block.length);
}
