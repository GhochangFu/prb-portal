// The file name of a checked document after a reload (R1-60 P18, revamp §8.6): the original name
// is not stored (owner answer OQ6 of R1-15), so the name is the document title with the extension
// of the stored type. Pure.

const EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
};

/** `<title>.pdf` for application/pdf, `<title>.jpg` for image/jpeg, else the title. */
export function shownFileName(title: string, contentType: string | null): string {
  const extension =
    contentType !== null && Object.hasOwn(EXTENSIONS, contentType) ? EXTENSIONS[contentType] : '';
  return `${title}${extension ?? ''}`;
}
