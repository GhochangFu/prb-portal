'use client';
// The upload of 1 file of the upload step (R1-15, design §12.1): the SHA-256 of the file, the link
// of the API, the PUT to the file store with the progress, and the confirm with the version of the
// draft. A failed PUT or a network error gives "Try again"; the retry asks for a new link. The
// runs of the page wait in 1 queue, so the confirms go one after the other (Q15). A field that waits
// in the queue shows the state uploading. No link, key or
// checksum goes to a log.
import type { DraftFile } from '@prb/application/form';
import { formatDateTime, formatFileSize, t, type FileUploadState, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  confirmUpload,
  requestUploadLink,
  type EditRefused,
  type EditUploadConfirmResult,
  type EditUploadLinkResult,
  type UploadConfirmResult,
  type UploadLinkResult,
} from '../../../lib/candidate-api.client';
import { applyLogInHref } from '../../../lib/drive-paths';
import { useUnmountSignal } from '../../../lib/use-unmount-signal';
import { requestSettle, useAnnounce } from '../ApplyLive';
import { useFileMemory } from '../files/FileMemory';
import { readFile } from '../files/load';
import { fileKeyOf } from '../files/memory';
import { uploadErrorText } from './messages';
import { putFile } from './put';

/** The API calls of an upload that is not an upload of the draft: the edit window (R1-85). */
export interface UploadCalls {
  link: (file: {
    slot: string;
    contentType: string;
    sizeBytes: number;
    sha256: string;
  }) => Promise<EditUploadLinkResult>;
  confirm: (uploadId: string) => Promise<EditUploadConfirmResult>;
  /** The text of a refusal of the edit. `announce` is false when the page shows a notice. */
  refused: (refusal: EditRefused) => { text: string; announce: boolean };
}

/** The queue of the page: each task starts after the task before it ends. */
export type UploadQueue = (task: () => Promise<void>) => Promise<void>;

/** The queue of the upload step and the latest version of the draft (a confirm changes it). */
export function useUploadQueue(version: number): {
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
} {
  const last = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef(version);
  // A newer view of the server (router.refresh) gives its version.
  useEffect(() => {
    if (version > latest.current) latest.current = version;
  }, [version]);
  const queue = useCallback<UploadQueue>((task) => {
    const next = last.current.then(task, task);
    last.current = next.catch(() => undefined);
    return next;
  }, []);
  const versionOf = useCallback(() => latest.current, []);
  const setVersion = useCallback((next: number) => {
    if (next > latest.current) latest.current = next;
  }, []);
  return { queue, versionOf, setVersion };
}

/** The state of 1 field. */
export interface FieldUpload {
  state: FileUploadState;
  progress: number;
  error: string | undefined;
  /**
   * The file of the state done or uploading: the name and the size. The name is the name that
   * `send` got (the browser name of a document, R1-60 P18), else `savedName`, else the title.
   */
  file: { name: string; size: number } | undefined;
  /** True when "Try again" can send the last file again. */
  canRetry: boolean;
  /** The uploaded file of this page: its preview needs no load (R1-153). */
  blob?: Blob | undefined;
}

export interface UploadOptions {
  lang: Lang;
  driveCode: string;
  /** The last date of the drive: the text of the notice after a refusal drive_not_open. */
  closesAt: string;
  /** true: the candidate can change some answers after the submit (R1-97). */
  editLater: boolean;
  file: DraftFile;
  title: string;
  /** The name of a checked file of the view (R1-60 P18). The default is the title. */
  savedName?: string | undefined;
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
  /** After a confirm: the slot is checked. */
  onChecked: (slot: string) => void;
  /** The default is the 2 calls of the draft. */
  calls?: UploadCalls | undefined;
}

/** The SHA-256 of the bytes as base64 (the form of the API). */
async function sha256Of(blob: Blob): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  let text = '';
  for (const byte of digest) text += String.fromCharCode(byte);
  return btoa(text);
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

export function useUpload(options: UploadOptions): FieldUpload & {
  /**
   * Sends the file: the content type of the API and the blob. `name` only shows in the state of
   * the field: it is not sent and not logged. False: an upload of the field runs.
   */
  send: (blob: Blob, contentType: string, name?: string) => boolean;
  /** Shows the text of a code with no request (a check of the browser). */
  refuse: (code: string, sizeBytes?: number) => void;
  retry: () => void;
} {
  const {
    lang,
    driveCode,
    closesAt,
    editLater,
    file,
    title,
    savedName,
    queue,
    versionOf,
    setVersion,
    onChecked,
    calls,
  } = options;
  const router = useRouter();
  const announce = useAnnounce();
  const memory = useFileMemory();
  // True from the send until the end of the run: 1 upload of the field at a time.
  const active = useRef(false);
  const signalOf = useUnmountSignal();
  const checked = file.state === 'checked' && file.sizeBytes !== null;
  const [field, setField] = useState<FieldUpload>({
    state: checked ? 'done' : 'empty',
    progress: 0,
    error: undefined,
    file: checked ? { name: savedName ?? title, size: file.sizeBytes ?? 0 } : undefined,
    canRetry: false,
  });
  // The last file that was sent: "Try again" sends it again with a new link.
  const pending = useRef<{ blob: Blob; contentType: string; name: string } | undefined>(undefined);

  const textOf = (code: string, params: Record<string, unknown> = {}, sizeBytes?: number) => {
    const size = numberOf(params.sizeBytes) ?? sizeBytes;
    return uploadErrorText(lang, code, {
      title,
      limits: file.limits,
      editLater,
      ...(size === undefined ? {} : { sizeBytes: size }),
      ...(typeof params.expected === 'string' ? { expected: params.expected } : {}),
    });
  };

  // An error is announced once, as a success is (WCAG 4.1.3): the focus can be away from it.
  const fail = (error: string, canRetry: boolean, announced = true): void => {
    setField((before) => ({ ...before, state: 'error', error, file: undefined, canRetry }));
    if (announced) announce(error);
  };

  const refusedEdit = (refusal: EditRefused): void => {
    const shown = calls?.refused(refusal);
    fail(shown?.text ?? textOf('failed'), false, shown?.announce);
  };

  // A closed drive (409 drive_not_open): the page then shows the files with no control, so this
  // field and its chooser go. The notice of the page takes the focus and the live region reads its
  // text (ClosedNotice, as after the submit). The field error is not announced: it goes away.
  const closed = (): void => {
    setField((before) => ({
      ...before,
      state: 'error',
      error: textOf('drive_not_open'),
      file: undefined,
      canRetry: false,
    }));
    requestSettle(t(lang, 'apply.closed', { date: formatDateTime(closesAt, lang) }));
    router.refresh();
  };

  const run = async (blob: Blob, contentType: string, name: string): Promise<void> => {
    const signal = signalOf();
    if (signal.aborted) return;
    setField({
      state: 'uploading',
      progress: 0,
      error: undefined,
      file: { name, size: blob.size },
      canRetry: false,
    });
    const sha256 = await sha256Of(blob);
    const declared = { slot: file.slot, contentType, sizeBytes: blob.size, sha256 };
    const link: UploadLinkResult | EditUploadLinkResult = await (calls === undefined
      ? requestUploadLink(driveCode, declared)
      : calls.link(declared));
    switch (link.status) {
      case 'ok':
        break;
      case 'unauthorized':
        window.location.assign(applyLogInHref(driveCode, lang));
        return;
      case 'invalid':
        fail(textOf(link.code, link.params, blob.size), true);
        return;
      case 'refused':
        if (link.code === 'drive_not_open') {
          closed();
          return;
        }
        fail(textOf(link.code), link.code === 'too_many_uploads');
        return;
      case 'unavailable':
        fail(textOf('storage_unavailable'), true);
        return;
      case 'network':
        fail(textOf('network'), true);
        return;
      case 'failed':
        fail(textOf('failed'), true);
        return;
      case 'answer':
        refusedEdit(link);
        return;
    }
    const put = await putFile(
      link.link,
      blob,
      (progress) => {
        setField((before) =>
          before.state === 'uploading' ? { ...before, progress: Math.min(100, progress) } : before,
        );
      },
      signal,
    );
    if (put === 'failed') {
      fail(textOf('network'), true);
      return;
    }
    const confirmed: UploadConfirmResult | EditUploadConfirmResult = await (calls === undefined
      ? confirmUpload(driveCode, link.link.uploadId, versionOf())
      : calls.confirm(link.link.uploadId));
    switch (confirmed.status) {
      case 'ok': {
        setVersion('view' in confirmed ? confirmed.view.version : confirmed.version);
        pending.current = undefined;
        if ('view' in confirmed) {
          // The memory of the page keeps the file for the other steps (R1-153).
          const saved = confirmed.view.files.find((item) => item.slot === file.slot);
          if (saved !== undefined) {
            memory.put(fileKeyOf(driveCode, file.slot, saved.checkedAt), readFile(blob));
          }
        }
        setField({
          blob,
          state: 'done',
          progress: 100,
          error: undefined,
          file: { name, size: blob.size },
          canRetry: false,
        });
        onChecked(file.slot);
        announce(t(lang, 'upload.done', { title, size: formatFileSize(blob.size, lang) }));
        router.refresh();
        return;
      }
      case 'unauthorized':
        window.location.assign(applyLogInHref(driveCode, lang));
        return;
      case 'invalid':
        fail(textOf(confirmed.code, confirmed.params, blob.size), true);
        return;
      case 'refused':
        if (confirmed.code === 'drive_not_open') {
          closed();
          return;
        }
        // A change in another window: the page reads the draft again.
        if (confirmed.code !== 'upload_expired') router.refresh();
        fail(textOf(confirmed.code), confirmed.code === 'upload_expired');
        return;
      case 'unavailable':
        fail(textOf('storage_unavailable'), true);
        return;
      case 'network':
        fail(textOf('network'), true);
        return;
      case 'failed':
        fail(textOf('failed'), true);
        return;
      case 'answer':
        refusedEdit(confirmed);
        return;
    }
  };

  // The field shows the state uploading at once, also while it waits in the queue: FileUpload
  // then has no chooser, so no second file can come in.
  const start = (): boolean => {
    const sent = pending.current;
    if (sent === undefined || active.current) return false;
    active.current = true;
    setField({
      state: 'uploading',
      progress: 0,
      error: undefined,
      file: { name: sent.name, size: sent.blob.size },
      canRetry: false,
    });
    void queue(() =>
      run(sent.blob, sent.contentType, sent.name).catch(() => {
        // An error of the browser (for example no crypto.subtle): the upload failed.
        fail(textOf('failed'), true);
      }),
    ).finally(() => {
      active.current = false;
    });
    return true;
  };

  return {
    ...field,
    send(blob, contentType, name) {
      if (active.current) return false;
      pending.current = { blob, contentType, name: name ?? title };
      return start();
    },
    refuse(code, sizeBytes) {
      if (active.current) return;
      pending.current = undefined;
      fail(textOf(code, {}, sizeBytes), false);
    },
    retry() {
      start();
    },
  };
}
