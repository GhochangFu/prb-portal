'use client';
// The upload of the official PDF in the browser (R1-131): the checksum, the signed link, the PUT to the
// store, and the confirm. No link and no checksum is logged.
import { confirmPdfUpload, putPdf, startPdfUpload } from './admin-api.client';
import { PDF_TEXT, UPLOAD_FAILED, uploadErrorText } from './official-pdf-view';

async function sha256Of(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

/** null after a good upload, else the message for the person. `onStep`: the text of the progress. */
export async function uploadOfficialPdf(
  code: string,
  file: File,
  onStep: (text: string) => void,
): Promise<string | null> {
  let sha256: string;
  try {
    sha256 = await sha256Of(file);
  } catch {
    // The file moved or cannot be read.
    return UPLOAD_FAILED;
  }
  const link = await startPdfUpload(code, {
    contentType: 'application/pdf',
    sizeBytes: file.size,
    sha256,
  });
  if (link.status === 'failed') return UPLOAD_FAILED;
  if (link.status === 'error') return uploadErrorText(link);
  onStep(PDF_TEXT.uploading);
  if (!(await putPdf(link.value, file))) return UPLOAD_FAILED;
  onStep(PDF_TEXT.confirming);
  const confirmed = await confirmPdfUpload(code, link.value.uploadId);
  if (confirmed.status === 'failed') return UPLOAD_FAILED;
  return confirmed.status === 'error' ? uploadErrorText(confirmed) : null;
}
