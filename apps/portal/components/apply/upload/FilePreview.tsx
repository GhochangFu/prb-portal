'use client';
// The preview of a checked photo or signature (R1-15). The HTML of the server has no link: after
// the mount the browser asks the API for a short read link (it expires after READ_LINK_TTL_SECONDS)
// and shows the picture from the file store. After a crop the preview is the blob: URL of the new
// file. The CSP allows the origin of the store in img-src (proxy.ts).
import { t, type Lang } from '@prb/ui';
import { useEffect, useState, type ReactElement } from 'react';
import { loadFileLink } from '../../../lib/candidate-api.client';

export interface FilePreviewProps {
  lang: Lang;
  driveCode: string;
  slot: string;
  title: string;
  widthPx: number;
  heightPx: number;
  /** A blob: URL of a file of this page; no read link then. */
  src?: string | undefined;
}

export function FilePreview(props: FilePreviewProps): ReactElement | null {
  const { lang, driveCode, slot, title, widthPx, heightPx, src } = props;
  const [link, setLink] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (src !== undefined) return;
    let live = true;
    void loadFileLink(driveCode, slot).then((url) => {
      if (live) setLink(url);
    });
    return () => {
      live = false;
    };
  }, [driveCode, slot, src]);
  const shown = src ?? link;
  if (shown === undefined) return null;
  return (
    <img
      className="rb-file-preview"
      src={shown}
      width={widthPx}
      height={heightPx}
      alt={t(lang, 'upload.previewAlt', { title })}
    />
  );
}
