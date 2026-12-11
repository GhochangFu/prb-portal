// A readable PDF starts with %PDF- and has %%EOF in its last 1024 bytes.
const EOF_WINDOW = 1024;

function textAt(bytes: Uint8Array, text: string, at: number): boolean {
  if (at < 0 || at + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[at + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

export function isReadablePdf(bytes: Uint8Array): boolean {
  if (!textAt(bytes, '%PDF-', 0)) return false;
  for (let at = Math.max(0, bytes.length - EOF_WINDOW); at < bytes.length; at += 1) {
    if (textAt(bytes, '%%EOF', at)) return true;
  }
  return false;
}
