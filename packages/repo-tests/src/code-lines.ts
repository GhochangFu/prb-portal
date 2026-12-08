// The code lines of a TypeScript text, with the number (from 1) of each line. A line that starts
// with // is a comment. A block comment starts with /* and ends with */: its lines are comments,
// and the code after */ on the last line stays. A line that starts with * outside a block comment
// is code.
export function codeLinesOf(source: string): { line: number; text: string }[] {
  const lines: { line: number; text: string }[] = [];
  let inBlock = false;
  source.split('\n').forEach((raw, index) => {
    let text = raw;
    if (inBlock) {
      const end = text.indexOf('*/');
      if (end === -1) return;
      inBlock = false;
      text = text.slice(end + 2);
    }
    let trimmed = text.trimStart();
    while (trimmed.startsWith('/*')) {
      const end = trimmed.indexOf('*/', 2);
      if (end === -1) {
        inBlock = true;
        return;
      }
      trimmed = trimmed.slice(end + 2).trimStart();
    }
    if (trimmed === '' || trimmed.startsWith('//')) return;
    lines.push({ line: index + 1, text: trimmed });
  });
  return lines;
}
