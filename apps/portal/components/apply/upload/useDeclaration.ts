'use client';
// The save of 1 upload declaration (R1-60, revamp §8.7, lead decision L5). A tick or an untick
// saves at once through the queue of the upload step, so the PUT goes after a running upload
// confirm and has the latest version of the draft (TC-R1-60-26). A second press while the request
// runs does nothing (planner decision P20). A failure keeps the stored state and gives a plain text
// (TC-R1-60-24). No body, name or text goes to a log.
import { DECLARATION_TEXTS, type DeclarationId, type DraftView } from '@prb/application/form';
import { formatDateTime, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { sectionNames } from '../../drives/DriveCard';
import { saveDeclaration, type DeclarationSaveResult } from '../../../lib/candidate-api.client';
import { applyLogInHref } from '../../../lib/drive-paths';
import { requestSettle } from '../ApplyLive';
import { useUnmountSignal } from '../../../lib/use-unmount-signal';
import { tickedOf } from './declarations';
import type { UploadQueue } from './useUpload';

export interface DeclarationState {
  /**
   * The state of the checkbox: while a request runs, the state that it asks for; else the stored
   * state that the page knows.
   */
  ticked: boolean;
  busy: boolean;
  /** The text of the notice. */
  error: string | undefined;
  toggle: (next: boolean) => void;
}

export interface DeclarationOptions {
  lang: Lang;
  view: DraftView;
  id: DeclarationId;
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
}

export function useDeclaration(options: DeclarationOptions): DeclarationState {
  const { lang, view, id, queue, versionOf, setVersion } = options;
  const router = useRouter();
  const signalOf = useUnmountSignal();
  // True from the press until the answer: 1 request at a time.
  const running = useRef(false);
  const [stored, setStored] = useState(() => tickedOf(view, id));
  const [asked, setAsked] = useState<boolean | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  // A new view of the server (router.refresh) gives the stored state.
  const [seen, setSeen] = useState(view);
  if (seen !== view) {
    setSeen(view);
    setStored(tickedOf(view, id));
  }

  const answer = (result: DeclarationSaveResult): void => {
    switch (result.status) {
      case 'ok':
        setVersion(result.view.version);
        setStored(tickedOf(result.view, id));
        router.refresh();
        return;
      case 'refused':
        if (result.code === 'draft_changed') {
          setError(t(lang, 'apply.changed'));
          router.refresh();
        } else if (result.code === 'drive_not_open') {
          // The page then shows the files with no control, so the checkbox goes. The notice of the
          // page takes the focus and the live region reads its text (ClosedNotice).
          setError(t(lang, 'upload.error.drive_not_open'));
          requestSettle(t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) }));
          router.refresh();
        } else {
          setError(t(lang, 'upload.declaration.outdated'));
        }
        return;
      case 'profile_incomplete':
        // The text of the profile (lead review); the page loads again and shows the link to the
        // profile, as for a draft whose profile misses a value.
        setError(
          t(lang, 'drives.profileIncomplete', {
            sections: sectionNames(result.missingSections, lang),
          }),
        );
        router.refresh();
        return;
      case 'unauthorized':
        window.location.assign(applyLogInHref(view.driveCode, lang));
        return;
      case 'failed':
        setError(t(lang, 'upload.declaration.failed'));
        return;
    }
  };

  const toggle = (next: boolean): void => {
    if (running.current) return;
    running.current = true;
    setAsked(next);
    setError(undefined);
    const run = async (): Promise<void> => {
      if (signalOf().aborted) return;
      let result: DeclarationSaveResult;
      try {
        result = await saveDeclaration(view.driveCode, id, {
          version: versionOf(),
          textVersion: DECLARATION_TEXTS[id].textVersion,
          lang,
          ticked: next,
        });
      } catch {
        result = { status: 'failed' };
      }
      answer(result);
    };
    void queue(run).finally(() => {
      running.current = false;
      setAsked(undefined);
    });
  };

  return { ticked: asked ?? stored, busy: asked !== undefined, error, toggle };
}
