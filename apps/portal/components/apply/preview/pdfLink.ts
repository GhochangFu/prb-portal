// The download link of the application PDF (R1-17 planner decision P13), with no React: the path
// of the download route, the answer of the route, and the key of the text under the link.

/** The path of the download route of a drive (the API on the origin of the portal). */
export function pdfPath(driveCode: string): string {
  return `/candidate/v1/drives/${driveCode}/application/pdf`;
}

export type PdfAnswer = 'ready' | 'not_ready' | 'unauthorized' | 'unavailable';

/** type 'opaqueredirect': ready. 404: not_ready. 401: unauthorized. Each other answer: unavailable. */
export function pdfAnswerOf(response: { type: string; status: number }): PdfAnswer {
  if (response.type === 'opaqueredirect') return 'ready';
  if (response.status === 404) return 'not_ready';
  if (response.status === 401) return 'unauthorized';
  return 'unavailable';
}

/** The key of the text under the link: the note, or the text of an answer. */
export function pdfNoteKey(
  answer: PdfAnswer | null,
): 'pdf.note' | 'pdf.notReady' | 'pdf.unavailable' {
  if (answer === 'not_ready') return 'pdf.notReady';
  if (answer === 'unavailable') return 'pdf.unavailable';
  return 'pdf.note';
}
