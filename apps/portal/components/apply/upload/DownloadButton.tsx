'use client';
// "Download" of an uploaded document (R1-60 P17, revamp §8.6, W10): the page has no link. At each
// click the button asks the API for a new short read link (R1-15 loadFileLink; the link of a
// document is an attachment, so the page stays) and goes to it. No link goes to a log.
import { Icon, t, type Lang } from '@prb/ui';
import { useRef, type ReactElement } from 'react';
import { loadFileLink } from '../../../lib/candidate-api.client';

/** A button "Download" with the title in a .rb-sr span. At the click: loadFileLink, then window.location.assign(url). undefined: onFailed(). */
export function DownloadButton(props: {
  lang: Lang;
  driveCode: string;
  slot: string;
  title: string;
  onFailed: () => void;
}): ReactElement {
  const { lang, driveCode, slot, title, onFailed } = props;
  // 1 request at a time: a second press during a request does nothing. The button is not
  // disabled, so it keeps the focus.
  const running = useRef(false);
  const onClick = (): void => {
    if (running.current) return;
    running.current = true;
    void loadFileLink(driveCode, slot)
      .then((url) => {
        if (url === undefined) onFailed();
        else window.location.assign(url);
      })
      .finally(() => {
        running.current = false;
      });
  };
  return (
    <button type="button" className="rb-btn rb-btn-tertiary rb-btn-sm" onClick={onClick}>
      <Icon name="download" />
      {t(lang, 'upload.docs.download')} <span className="rb-sr">{title}</span>
    </button>
  );
}
