// The object key of an application PDF (R1-17 lead decision L5): no name, no number, no slot.
import { newUploadId } from '@prb/files';

export function newDocumentKey(driveCode: string): string {
  return `documents/${driveCode}/${newUploadId()}`;
}
