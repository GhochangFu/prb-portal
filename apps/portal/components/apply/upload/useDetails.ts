'use client';
// The details of the documents on the upload step (R1-153). The rules of the drive run in the
// browser on the typed values, so that a document that a date makes necessary shows at once. Each
// upload and each tick of the page first saves the typed details in the same queue: the server then
// also needs the new document, and the version of the draft goes forward 1 step at a time. A value
// with an error is not sent; the check of "Save and continue" shows it.
import {
  checkSection,
  detailsSectionOf,
  editFormRulesOf,
  type DraftDocument,
  type DraftView,
  type FieldIssue,
} from '@prb/application/form';
import { formatDateTime, t, type Lang, type MessageKey } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { saveDraftSection } from '../../../lib/candidate-api.client';
import { applyLogInHref } from '../../../lib/drive-paths';
import { requestSettle, useAnnounce } from '../ApplyLive';
import { browserDayOf } from '../../../lib/browser-day';
import { readSectionValues } from '../formValues';
import {
  brokenRulesOf,
  profileOf,
  shownErrorsOf,
  type BrokenRule,
  type ShownError,
} from '../useDraftSave';
import type { UploadQueue } from './useUpload';

export interface DetailsControl {
  /** false: no document of the drive has details. Then the other values are those of the view. */
  active: boolean;
  /** The fields that show with the typed values. */
  visible: readonly string[];
  /** The documents with `needed` for the typed values. */
  documents: DraftDocument[];
  /** A new number: the inputs mount again with the values of the server. */
  epoch: number;
  saving: boolean;
  notice: MessageKey | undefined;
  /** Runs the rules on the typed values. */
  onChange: () => void;
  /** The errors of the typed values, also a required value that is missing. */
  check: () => ShownError[];
  /** Saves the typed values in the queue. true: they are saved, or they did not change. */
  save: () => Promise<boolean>;
  /** R1-157: the rules that the saved answers break. */
  broken: () => BrokenRule[];
  /** The queue of the page; each task first saves the typed values. */
  queue: UploadQueue;
  /** As queue, but the task does not run when the save failed (R1-172). */
  queueIfSaved: UploadQueue;
}

const REQUIRED = 'required';

export function useDetails(options: {
  lang: Lang;
  view: DraftView;
  form: RefObject<HTMLFormElement | null>;
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
  /** The errors of the server for the typed values. */
  onInvalid: (errors: ShownError[]) => void;
  /** R1-172: the count of the copied documents: a copy changes the details of its document. */
  copies: number;
}): DetailsControl {
  const { lang, view, form, queue, versionOf, setVersion, onInvalid, copies } = options;
  const router = useRouter();
  const announce = useAnnounce();
  const section = detailsSectionOf(view);
  const rules = useMemo(
    () => (section === null ? null : editFormRulesOf(view.form, view.documents)),
    [section, view.form, view.documents],
  );
  const fields = useMemo(
    () => view.form.fields.filter((field) => field.section === section),
    [view.form, section],
  );
  const [visible, setVisible] = useState<readonly string[]>(view.visibleFields);
  const [needed, setNeeded] = useState<readonly string[]>(() => neededOf(view));
  const [epoch, setEpoch] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<MessageKey | undefined>(undefined);
  /** The values of the last save, or of the view. */
  const saved = useRef<string>('');
  /** The view with the eligibility of the last save. */
  const judged = useRef<DraftView>(view);
  /** true: the next view of the server replaces the typed values. */
  const reload = useRef(false);

  const storedText = JSON.stringify(
    fields.map(({ id }) => (Object.hasOwn(view.values, id) ? view.values[id] : null)),
  );
  // The view of the server is the last state that is saved.
  useEffect(() => {
    saved.current = storedText;
    judged.current = view;
    if (!reload.current) return;
    reload.current = false;
    setVisible(view.visibleFields);
    setNeeded(neededOf(view));
    setEpoch((n) => n + 1);
  }, [storedText, view]);

  const evaluate = () => {
    if (rules === null || section === null || form.current === null) return null;
    const values = readSectionValues(new FormData(form.current), fields);
    const checked = checkSection(
      rules,
      section,
      values,
      view.values,
      profileOf(view),
      browserDayOf(view),
    );
    return { values, ...checked };
  };

  const onChange = (): void => {
    const next = evaluate();
    if (next === null) return;
    const shown = next.result.visibleFields;
    if (shown.join() !== visible.join()) setVisible(shown);
    const slots = next.result.requiredDocuments.map((id) => `document.${id}`);
    if (slots.join() !== needed.join()) setNeeded(slots);
  };

  // After a copy the inputs of its document have new values: the rules run on them, so that a
  // document that a copied date makes necessary shows at once.
  const recheck = useRef(onChange);
  useEffect(() => {
    recheck.current = onChange;
  });
  useEffect(() => {
    if (copies > 0) recheck.current();
  }, [copies]);

  const check = (): ShownError[] => {
    const next = evaluate();
    if (next === null) return [];
    const missing: FieldIssue[] = next.result.fieldErrors.flatMap(({ path, code }) => {
      const field = fields.find((item) => path === `values.${item.id}`);
      return field !== undefined && code === REQUIRED
        ? [{ path, fieldId: field.id, code, params: {} }]
        : [];
    });
    // In the order of the page.
    const order = fields.map((field) => field.id);
    return shownErrorsOf(
      lang,
      view.form,
      [...next.issues, ...missing].sort(
        (a, b) => order.indexOf(a.fieldId) - order.indexOf(b.fieldId),
      ),
    );
  };

  /** The save itself. It runs in the queue. */
  const run = async (): Promise<boolean> => {
    const next = evaluate();
    if (next === null || section === null) return true;
    const wrong = new Set(next.issues.map((issue) => issue.fieldId));
    const values = Object.fromEntries(Object.entries(next.values).filter(([id]) => !wrong.has(id)));
    const text = JSON.stringify(
      fields.map(({ id }) => (Object.hasOwn(values, id) ? values[id] : null)),
    );
    if (text === saved.current) return true;
    setSaving(true);
    setNotice(undefined);
    const result = await saveDraftSection(view.driveCode, section, {
      version: versionOf(),
      values,
    });
    setSaving(false);
    switch (result.status) {
      case 'saved':
        saved.current = text;
        judged.current = result.view;
        setVersion(result.view.version);
        router.refresh();
        return true;
      case 'invalid':
        onInvalid(shownErrorsOf(lang, view.form, result.fields));
        return false;
      case 'changed':
        // The latest answers of the server replace the typed values.
        reload.current = true;
        setNotice('apply.changed');
        announce(t(lang, 'apply.changed'));
        router.refresh();
        return false;
      case 'closed':
        requestSettle(t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) }));
        router.refresh();
        return false;
      case 'submitted':
        requestSettle(t(lang, view.editWindow === null ? 'submit.locked' : 'submit.lockedEdit'));
        router.refresh();
        return false;
      case 'unauthorized':
        window.location.assign(applyLogInHref(view.driveCode, lang));
        return false;
      case 'too_large':
        setNotice('apply.tooLarge');
        return false;
      case 'unavailable':
        setNotice('apply.unavailable');
        return false;
      case 'profile_incomplete':
      case 'failed':
        setNotice('apply.failed');
        return false;
    }
  };
  // The queue runs a task later: it takes the save of the latest render.
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });

  const save = useCallback(async (): Promise<boolean> => {
    let ok = false;
    await queue(async () => {
      ok = await latest.current();
    }).catch(() => undefined);
    return ok;
  }, [queue]);

  const queueWithSave = useCallback<UploadQueue>(
    (task) =>
      queue(async () => {
        // The server refuses the task itself when it needs a value that could not be saved.
        await latest.current().catch(() => false);
        await task();
      }),
    [queue],
  );

  const queueIfSaved = useCallback<UploadQueue>(
    (task) =>
      queue(async () => {
        if (await latest.current().catch(() => false)) await task();
      }),
    [queue],
  );

  const active = section !== null;
  return {
    active,
    visible,
    documents: active
      ? view.documents.map((document) => ({
          ...document,
          needed: needed.includes(document.slot),
        }))
      : view.documents,
    epoch,
    saving,
    notice,
    onChange,
    check,
    save,
    broken: () => brokenRulesOf(lang, judged.current),
    queue: active ? queueWithSave : queue,
    queueIfSaved: active ? queueIfSaved : queue,
  };
}

function neededOf(view: DraftView): string[] {
  return view.documents.filter((document) => document.needed).map((document) => document.slot);
}
