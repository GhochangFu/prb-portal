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

// The trailer of a PDF with a password has /Encrypt: a reference (12 0 R) or a dictionary. The
// trailer is never compressed, so the entry is in the bytes as text.
const ENCRYPT_ENTRY = /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/;

/** true for each encrypted PDF, also one that opens with no password but limits print or copy. */
export function isEncryptedPdf(bytes: Uint8Array): boolean {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1');
  return ENCRYPT_ENTRY.test(text);
}
