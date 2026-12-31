'use client';
// The state of the draft PDF on the last step (R1-153 part 3). The page asks for the PDF of the
// place that is typed; the worker makes it, and the page reads the state each 2 seconds, then each 5
// seconds. "Open" loads the PDF from the file store into the page; "Download" goes to the link of
// the store, so it also works when the browser cannot show a PDF or cannot load the file. The tick
// goes to the server. A change of the place, a refusal of the server, or a draft that the server
// replaced or removed makes the draft old: the box then offers a new one. A new version of the answers mounts the step again (its key), and the draft starts again too.
import { parsePlace, type DraftView } from '@prb/application/form';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  confirmDraftPdf,
  openDraftPdf,
  readDraftPdf,
  type DraftPdfState,
} from '../../../lib/candidate-api.client';
import { fetchLink } from '../files/load';
import type { LoadedFile } from '../files/memory';

const FAST_MS = 2000;
const SLOW_MS = 5000;
const SLOW_AFTER_MS = 30_000;
/** A draft PDF has 2 to 5 pages and 2 small pictures. */
const MAX_BYTES = 10 * 1024 * 1024;

export interface DraftPdf {
  /** undefined: no draft PDF of the content that is on the page. */
  draft: DraftPdfState | undefined;
  /** The content changed after a draft PDF. */
  old: boolean;
  /** The worker takes more than 30 seconds. */
  slow: boolean;
  /** The load of the PDF from the store failed. */
  noLoad: boolean;
  /** An open, a download or a tick is in work. */
  busy: boolean;
  /** The file of the larger view; undefined: the view is closed. */
  file: LoadedFile | undefined;
  /** The box shows a tick (from the press, before the answer of the server). */
  ticked: boolean;
  /** The server has the tick. A tick that is on its way: its answer. */
  checked: () => boolean | Promise<boolean>;
  start: (draft: DraftPdfState, place: string) => void;
  /** The place that is typed now. */
  placeIs: (place: string) => void;
  drop: () => void;
  open: () => void;
  download: () => void;
  close: () => void;
  tick: (on: boolean) => void;
}

const normal = (typed: string): string => {
  const place = parsePlace(typed);
  return place.ok ? place.place : '';
};

export function useDraftPdf(view: DraftView): DraftPdf {
  const { driveCode } = view;
  const [draft, setDraft] = useState<DraftPdfState | undefined>(undefined);
  const [old, setOld] = useState(false);
  const [slow, setSlow] = useState(false);
  const [noLoad, setNoLoad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<LoadedFile | undefined>(undefined);
  const [ticked, setTicked] = useState(false);
  /** The place of the draft. */
  const place = useRef('');
  /** The place that is typed now, also before a draft and during its request. */
  const now = useRef('');
  // The answer of the server to the tick.
  const sent = useRef<boolean | Promise<boolean>>(false);
  // The draft of the page: an answer of an older one changes nothing.
  const current = useRef<string | undefined>(undefined);

  useEffect(
    () => () => {
      current.current = undefined;
    },
    [],
  );

  const reset = useCallback((next: DraftPdfState | undefined, isOld: boolean) => {
    current.current = next?.id;
    sent.current = false;
    setDraft(next);
    setOld(isOld);
    setSlow(false);
    setNoLoad(false);
    setBusy(false);
    setFile(undefined);
    setTicked(false);
  }, []);

  const id = draft?.id;
  const waits = draft?.state === 'requested' && !ticked;
  useEffect(() => {
    if (id === undefined || !waits) return;
    let waited = 0;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const next = (): void => {
      const late = waited >= SLOW_AFTER_MS;
      if (late) setSlow(true);
      const pause = late ? SLOW_MS : FAST_MS;
      waited += pause;
      timer = setTimeout(() => {
        void readDraftPdf(driveCode, id).then((state) => {
          if (!live) return;
          if (state === 'gone') {
            reset(undefined, true);
            return;
          }
          if (state !== undefined) setDraft(state);
          next();
        });
      }, pause);
    };
    next();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [driveCode, id, waits, reset]);

  /** Runs 1 call for the draft of the page. */
  const run = (work: (id: string) => Promise<void>): void => {
    if (busy || id === undefined) return;
    setBusy(true);
    void work(id).finally(() => {
      if (current.current === id) setBusy(false);
    });
  };
  /** The server gave no link: the draft can be replaced or removed. */
  const noLink = async (of: string): Promise<void> => {
    const state = await readDraftPdf(driveCode, of);
    if (current.current !== of) return;
    if (state === 'gone') reset(undefined, true);
    else setNoLoad(true);
  };
  const opened = (of: string): void => {
    setDraft((before) => (before?.id === of ? { ...before, opened: true } : before));
  };

  return {
    draft,
    old,
    slow,
    noLoad,
    busy,
    file,
    ticked,
    checked: () => sent.current,
    start: (next, typed) => {
      place.current = normal(typed);
      // The place changed during the request.
      if (now.current === place.current) reset(next, false);
      else reset(undefined, true);
    },
    placeIs: (typed) => {
      now.current = normal(typed);
      if (draft !== undefined && normal(typed) !== place.current) reset(undefined, true);
    },
    drop: () => {
      reset(undefined, true);
    },
    open: () => {
      run(async (of) => {
        setNoLoad(false);
        const url = await openDraftPdf(driveCode, of);
        if (url === undefined) {
          await noLink(of);
          return;
        }
        const loaded = await fetchLink(url, MAX_BYTES);
        if (current.current !== of) return;
        if (loaded.status !== 'ready') {
          setNoLoad(true);
          return;
        }
        opened(of);
        setFile(loaded);
      });
    },
    download: () => {
      run(async (of) => {
        setNoLoad(false);
        const url = await openDraftPdf(driveCode, of);
        if (url === undefined) {
          await noLink(of);
          return;
        }
        if (current.current !== of) return;
        // The answer of the store says "attachment": the page stays.
        window.location.assign(url);
        opened(of);
      });
    },
    close: () => {
      setFile(undefined);
    },
    tick: (on) => {
      if (!on) {
        sent.current = false;
        setTicked(false);
        return;
      }
      if (id === undefined || busy) return;
      setTicked(true);
      if (draft?.confirmed === true) {
        sent.current = true;
        return;
      }
      const answer = confirmDraftPdf(driveCode, id, draft?.state === 'made' ? 'pdf' : 'preview');
      const result = answer.then((state) => state?.confirmed === true);
      sent.current = result;
      run(async (of) => {
        const state = await answer;
        if (current.current !== of) return;
        if (state?.confirmed === true) {
          setDraft(state);
          if (sent.current === result) sent.current = true;
          return;
        }
        sent.current = false;
        setTicked(false);
        const after = await readDraftPdf(driveCode, of);
        if (current.current !== of) return;
        if (after === undefined || after === 'gone') reset(undefined, true);
        else setDraft(after);
      });
    },
  };
}
