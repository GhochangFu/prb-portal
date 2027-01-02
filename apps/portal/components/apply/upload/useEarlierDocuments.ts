'use client';
// The documents of an earlier application on the upload step (R1-172). The offers load after the
// page shows, and again when the needed documents with no file change in the view of the server.
// An error of the load gives no offer and no text. "Use the earlier one" runs in the upload queue of
// the page, after the save of the typed details; it does not run when that save failed.
import type { DraftDocument, DraftView } from '@prb/application/form';
import { formatDateTime, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  applyEarlierDocument,
  loadEarlierDocuments,
  type EarlierOffer,
  type EarlierUseResult,
} from '../../../lib/candidate-api.client';
import { applyLogInHref } from '../../../lib/drive-paths';
import { requestSettle, useAnnounce } from '../ApplyLive';
import { uploadErrorText } from './messages';
import { fieldIdOf } from './slot';
import type { UploadQueue } from './useUpload';

export interface EarlierControl {
  offerOf: (slot: string) => EarlierOffer | undefined;
  /** The last result of the row that is not a success. */
  messageOf: (slot: string) => string | undefined;
  isBusy: (slot: string) => boolean;
  use: (document: DraftDocument) => void;
  /** The earlier document cannot be used: its box goes away for this page. */
  onGone: (slot: string) => void;
  /** A newer application has the document: the offers load again. */
  onChanged: (slot: string) => void;
}

/** Runs the change of a row. The chooser of the row takes the focus when its button is gone. */
function keepFocus(slot: string, change: () => void): void {
  const box = () => window.document.getElementById(fieldIdOf(slot));
  const here = box()?.contains(window.document.activeElement) === true;
  flushSync(change);
  const next = box();
  const active = window.document.activeElement;
  // The box itself has the focus when the buttons went away (EarlierButtons).
  if (!here || next === null || (active !== next && next.contains(active))) return;
  (next.querySelector<HTMLElement>('input[type="file"]') ?? next).focus();
}

export function useEarlierDocuments(options: {
  lang: Lang;
  view: DraftView;
  /** The queue that saves the typed details first and stops when the save failed. */
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
  /** After a copy: the new view. It runs in the same render as the change of the row. */
  onUsed: (document: DraftDocument, view: DraftView) => void;
}): EarlierControl {
  const { lang, view, queue, versionOf, setVersion, onUsed } = options;
  const { driveCode } = view;
  const router = useRouter();
  const announce = useAnnounce();
  const [offers, setOffers] = useState<readonly EarlierOffer[]>([]);
  const [messages, setMessages] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [round, setRound] = useState(0);
  // The state of the same moment: 2 presses can come before a render.
  const running = useRef(new Set<string>());

  const open = view.documents
    .filter(
      ({ slot, needed }) =>
        needed && view.files.find((file) => file.slot === slot)?.state !== 'checked',
    )
    .map(({ slot }) => slot)
    .join();
  useEffect(() => {
    if (open === '') return;
    let live = true;
    void loadEarlierDocuments(driveCode).then((next) => {
      if (live) setOffers(next);
    });
    return () => {
      live = false;
    };
  }, [driveCode, open, round]);

  const say = useCallback((slot: string, message: string | undefined) => {
    setMessages((before) => {
      const next = new Map(before);
      if (message === undefined) next.delete(slot);
      else next.set(slot, message);
      return next;
    });
  }, []);

  const takeAway = (slot: string, message: string): void => {
    keepFocus(slot, () => {
      setGone((before) => new Set([...before, slot]));
      end(slot);
      say(slot, message);
    });
    announce(message);
    // Another window can have put a file in the slot.
    router.refresh();
  };
  const onGone = (slot: string): void => {
    takeAway(slot, t(lang, 'upload.earlier.gone'));
  };
  const onChanged = (slot: string): void => {
    const message = t(lang, 'upload.earlier.changed');
    setRound((n) => n + 1);
    say(slot, message);
    announce(message);
  };
  const end = (slot: string): void => {
    running.current.delete(slot);
    setBusy(new Set(running.current));
  };

  const settle = (document: DraftDocument, result: EarlierUseResult): void => {
    const { slot } = document;
    const title = document.label[lang];
    const fail = (code: string): void => {
      const text = uploadErrorText(lang, code, {
        title,
        limits: document.limits,
        editLater: view.editWindow !== null,
      });
      say(slot, text);
      announce(text);
    };
    switch (result.status) {
      case 'ok':
        setVersion(result.view.version);
        keepFocus(slot, () => {
          end(slot);
          onUsed(document, result.view);
        });
        announce(t(lang, 'upload.earlier.added'));
        router.refresh();
        return;
      case 'gone':
        onGone(slot);
        return;
      case 'password_protected':
        takeAway(slot, t(lang, 'upload.error.password_protected'));
        return;
      case 'unauthorized':
        window.location.assign(applyLogInHref(driveCode, lang));
        return;
      case 'unavailable':
        fail('storage_unavailable');
        return;
      case 'network':
      case 'failed':
        fail(result.status);
        return;
      case 'refused':
        break;
    }
    switch (result.code) {
      case 'earlier_document_changed':
        onChanged(slot);
        return;
      case 'drive_not_open':
        requestSettle(t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) }));
        router.refresh();
        return;
      case 'draft_changed':
        setRound((n) => n + 1);
        router.refresh();
        fail(result.code);
        return;
      case 'application_submitted':
        router.refresh();
        fail(result.code);
        return;
      case 'too_many_uploads':
        fail(result.code);
        return;
    }
  };
  // The queue runs a task later: it takes the functions of the latest render.
  const latest = useRef(settle);
  useEffect(() => {
    latest.current = settle;
  });

  const offerOf = (slot: string): EarlierOffer | undefined =>
    gone.has(slot) ? undefined : offers.find((offer) => offer.slot === slot);

  return {
    offerOf,
    messageOf: (slot) => messages.get(slot),
    isBusy: (slot) => busy.has(slot),
    use: (document) => {
      const { slot } = document;
      const offer = offerOf(slot);
      if (offer === undefined || running.current.has(slot)) return;
      running.current.add(slot);
      setBusy(new Set(running.current));
      say(slot, undefined);
      void queue(async () => {
        const { applicationNo } = offer;
        const body = { version: versionOf(), applicationNo };
        latest.current(document, await applyEarlierDocument(driveCode, slot, body));
      })
        .catch(() => undefined)
        .finally(() => {
          end(slot);
        });
    },
    onGone,
    onChanged,
  };
}
