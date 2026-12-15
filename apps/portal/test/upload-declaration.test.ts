// @vitest-environment jsdom
// The 2 upload declarations in the portal (R1-60, revamp §8.1, §8.2, §8.7, lead decision L5): the
// texts of the constant, the checkbox, the hook that saves a tick through the upload queue of the
// page, and the state of the upload step in the stepper (planner decision P19).
import {
  DECLARATION_TEXTS,
  DECLARATION_IDS,
  type DraftView,
  type StoredDeclaration,
} from '@prb/application/form';
import { t, type MessageKey } from '@prb/ui';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveDeclaration: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { useUploadQueue } = await import('../components/apply/upload/useUpload.js');
const { useDeclaration } = await import('../components/apply/upload/useDeclaration.js');
const { DeclarationCheckbox } = await import('../components/apply/upload/DeclarationCheckbox.js');
const { tickedOf } = await import('../components/apply/upload/declarations.js');
const { stateOf, stepperStepsOf } = await import('../components/apply/steps.js');
type DeclarationState = ReturnType<typeof useDeclaration>;
type Queue = ReturnType<typeof useUploadQueue>;

const saveDeclaration = vi.mocked(client.saveDeclaration);

const CODE = 'wbp_cons_2024';
const DP = 'I have seen how the photo must look, and I uploaded and cropped it accordingly.';
const DS = 'I have seen how to sign, and I uploaded and cropped it accordingly.';
const T1 = '2024-03-10T06:30:00.000Z';

function stored(id: 'photo' | 'signature', textVersion = 1): StoredDeclaration {
  return {
    textKey: DECLARATION_TEXTS[id].textKey,
    textVersion,
    lang: 'en',
    tickedAt: T1,
  };
}

let assign: ReturnType<typeof vi.fn>;
beforeEach(() => {
  assign = vi.fn();
  vi.stubGlobal('location', { assign });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** A deferred promise: the test resolves it. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// The host of the hook: the queue of the page and the photo declaration.
let state: DeclarationState;
let page: Queue;

function Host(props: { view: DraftView; lang?: 'en' | 'bn' }): ReactElement {
  page = useUploadQueue(props.view.version);
  state = useDeclaration({
    lang: props.lang ?? 'en',
    view: props.view,
    id: 'photo',
    queue: page.queue,
    versionOf: page.versionOf,
    setVersion: page.setVersion,
  });
  return createElement('p', null, state.error ?? '');
}

async function settled(): Promise<void> {
  await waitFor(() => {
    expect(state.busy).toBe(false);
  });
}

describe('the texts of the declarations', () => {
  it('TC-R1-60-54 (texts) the keys of the constant are texts of @prb/ui', () => {
    expect(DECLARATION_IDS).toEqual(['photo', 'signature']);
    expect(t('en', DECLARATION_TEXTS.photo.textKey as MessageKey)).toBe(DP);
    expect(t('en', DECLARATION_TEXTS.signature.textKey as MessageKey)).toBe(DS);
    for (const id of DECLARATION_IDS) {
      const key = DECLARATION_TEXTS[id].textKey as MessageKey;
      expect(t('bn', key)).not.toBe(key);
      expect(t('bn', key)).not.toBe('');
    }
  });
});

describe('the declaration checkbox', () => {
  it('TC-R1-60-21 (checkbox) disabled with a hint until it is enabled', () => {
    const onChange = vi.fn();
    const props = {
      lang: 'en' as const,
      id: 'rb-upload-photo-declaration',
      label: DP,
      hintId: 'rb-upload-photo-hint',
      checked: false,
      onChange,
    };
    const off = render(createElement(DeclarationCheckbox, { ...props, enabled: false }));
    const box = off.container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (box === null) throw new Error('no checkbox');
    expect(box.id).toBe('rb-upload-photo-declaration');
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
    expect(box.closest('label')?.classList.contains('rb-choice')).toBe(true);
    expect(box.closest('label')?.textContent).toBe(DP);
    expect(box.getAttribute('aria-describedby')).toBe('rb-upload-photo-hint');
    const hint = off.container.querySelector('#rb-upload-photo-hint');
    expect(hint?.tagName).toBe('P');
    expect(hint?.classList.contains('rb-hint')).toBe(true);
    expect(hint?.textContent).toBe('Open "See the rules and samples" first.');
    expect(hint?.hasAttribute('hidden')).toBe(false);
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledTimes(0);
    cleanup();

    const on = render(createElement(DeclarationCheckbox, { ...props, enabled: true }));
    const enabled = on.container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (enabled === null) throw new Error('no checkbox');
    expect(enabled.disabled).toBe(false);
    expect(enabled.hasAttribute('aria-describedby')).toBe(false);
    expect(on.container.querySelector('#rb-upload-photo-hint')).toBeNull();
    fireEvent.click(enabled);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
    cleanup();

    // A checked box gives false.
    const checked = render(
      createElement(DeclarationCheckbox, { ...props, enabled: true, checked: true }),
    );
    const box2 = checked.container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(box2?.checked).toBe(true);
    fireEvent.click(box2 as HTMLInputElement);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});

describe('the hook of a declaration', () => {
  it('TC-R1-60-22, -23 (hook) a tick and an untick send the version of the page', async () => {
    const view = draftView(CODE, { version: 6 });
    saveDeclaration.mockResolvedValueOnce({
      status: 'ok',
      view: draftView(CODE, { version: 7, declarations: { photo: stored('photo') } }),
    });
    render(createElement(Host, { view }));
    expect(state.ticked).toBe(false);
    act(() => {
      state.toggle(true);
    });
    await settled();
    expect(saveDeclaration).toHaveBeenCalledTimes(1);
    expect(saveDeclaration).toHaveBeenLastCalledWith(CODE, 'photo', {
      version: 6,
      textVersion: 1,
      lang: 'en',
      ticked: true,
    });
    expect(state.ticked).toBe(true);
    expect(state.error).toBeUndefined();
    expect(page.versionOf()).toBe(7);
    expect(router.refresh).toHaveBeenCalledTimes(1);

    saveDeclaration.mockResolvedValueOnce({
      status: 'ok',
      view: draftView(CODE, { version: 8, declarations: {} }),
    });
    act(() => {
      state.toggle(false);
    });
    await settled();
    expect(saveDeclaration).toHaveBeenCalledTimes(2);
    expect(saveDeclaration).toHaveBeenLastCalledWith(CODE, 'photo', {
      version: 7,
      textVersion: 1,
      lang: 'en',
      ticked: false,
    });
    expect(state.ticked).toBe(false);
    expect(page.versionOf()).toBe(8);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-60-22 (hook) the language of the page goes in the body; a new view sets the state', async () => {
    const view = draftView(CODE, { version: 3 });
    saveDeclaration.mockResolvedValueOnce({
      status: 'ok',
      view: draftView(CODE, { version: 4, declarations: { photo: stored('photo') } }),
    });
    const host = render(createElement(Host, { view, lang: 'bn' }));
    act(() => {
      state.toggle(true);
    });
    await settled();
    expect(saveDeclaration).toHaveBeenLastCalledWith(CODE, 'photo', {
      version: 3,
      textVersion: 1,
      lang: 'bn',
      ticked: true,
    });
    // router.refresh gives a new view of the server: the hook takes its stored state.
    host.rerender(
      createElement(Host, { view: draftView(CODE, { version: 5, declarations: {} }), lang: 'bn' }),
    );
    expect(state.ticked).toBe(false);
    host.rerender(
      createElement(Host, {
        view: draftView(CODE, { version: 6, declarations: { photo: stored('photo') } }),
        lang: 'bn',
      }),
    );
    expect(state.ticked).toBe(true);
  });

  it('TC-R1-60-24 (hook) a failed tick goes back and gives a plain text', async () => {
    const cases: [() => void, string, number][] = [
      [
        () => saveDeclaration.mockResolvedValueOnce({ status: 'refused', code: 'draft_changed' }),
        'Your application changed in another window. We loaded the latest answers.',
        1,
      ],
      [
        () =>
          saveDeclaration.mockResolvedValueOnce({
            status: 'refused',
            code: 'declaration_outdated',
          }),
        'The text of this declaration changed. Read it again, then tick it.',
        0,
      ],
      [
        () => saveDeclaration.mockResolvedValueOnce({ status: 'refused', code: 'drive_not_open' }),
        t('en', 'upload.error.drive_not_open'),
        1,
      ],
      [
        () => saveDeclaration.mockResolvedValueOnce({ status: 'failed' }),
        'We could not save your tick. Try again.',
        0,
      ],
      [
        () => saveDeclaration.mockRejectedValueOnce(new Error('network')),
        'We could not save your tick. Try again.',
        0,
      ],
    ];
    for (const [arrange, text, refreshes] of cases) {
      arrange();
      const host = render(createElement(Host, { view: draftView(CODE, { version: 6 }) }));
      act(() => {
        state.toggle(true);
      });
      await settled();
      expect(state.ticked).toBe(false);
      expect(state.error).toBe(text);
      expect(host.container.textContent).toBe(text);
      for (const bad of ['409', '503', 'draft_changed', 'declaration_outdated', 'stack']) {
        expect(text).not.toContain(bad);
      }
      expect(router.refresh).toHaveBeenCalledTimes(refreshes);
      expect(page.versionOf()).toBe(6);
      // The next try clears the text.
      saveDeclaration.mockResolvedValueOnce({
        status: 'ok',
        view: draftView(CODE, { version: 7, declarations: { photo: stored('photo') } }),
      });
      act(() => {
        state.toggle(true);
      });
      expect(state.error).toBeUndefined();
      await settled();
      cleanup();
      vi.clearAllMocks();
    }

    // 401: the page goes to the log-in page with the way back.
    saveDeclaration.mockResolvedValueOnce({ status: 'unauthorized' });
    render(createElement(Host, { view: draftView(CODE, { version: 6 }) }));
    act(() => {
      state.toggle(true);
    });
    await settled();
    expect(assign).toHaveBeenCalledTimes(1);
    expect(String(assign.mock.calls[0]?.[0])).toMatch(/^\/log-in\?returnTo=/);
    expect(state.ticked).toBe(false);
  });

  it('TC-R1-60-24 (hook) a tick refused with profile_incomplete gives the text of the profile', async () => {
    saveDeclaration.mockResolvedValueOnce({
      status: 'profile_incomplete',
      missingSections: ['address'],
    });
    render(createElement(Host, { view: draftView(CODE, { version: 6 }) }));
    act(() => {
      state.toggle(true);
    });
    await settled();
    expect(state.ticked).toBe(false);
    expect(state.error).toBe(
      t('en', 'drives.profileIncomplete', { sections: t('en', 'profile.section.address') }),
    );
    // The page loads again: the server page shows the notice with the link to the profile.
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-60-25 (hook) a second press while the request runs sends nothing', async () => {
    const answer = deferred<Awaited<ReturnType<typeof client.saveDeclaration>>>();
    saveDeclaration.mockReturnValueOnce(answer.promise);
    render(createElement(Host, { view: draftView(CODE, { version: 6 }) }));
    act(() => {
      state.toggle(true);
      state.toggle(true);
    });
    act(() => {
      state.toggle(false);
    });
    expect(state.busy).toBe(true);
    await waitFor(() => {
      expect(saveDeclaration).toHaveBeenCalledTimes(1);
    });
    answer.resolve({
      status: 'ok',
      view: draftView(CODE, { version: 7, declarations: { photo: stored('photo') } }),
    });
    await settled();
    expect(saveDeclaration).toHaveBeenCalledTimes(1);
    expect(state.ticked).toBe(true);
  });

  it('TC-R1-60-26 (hook) a tick waits for the upload of the queue', async () => {
    render(createElement(Host, { view: draftView(CODE, { version: 4 }) }));
    const upload = deferred<undefined>();
    const order: string[] = [];
    void page.queue(async () => {
      await upload.promise;
      order.push('confirm');
      page.setVersion(5);
    });
    saveDeclaration.mockImplementationOnce((_code, _id, body) => {
      order.push(`declaration:${String(body.version)}`);
      return Promise.resolve({
        status: 'ok',
        view: draftView(CODE, { version: 6, declarations: { photo: stored('photo') } }),
      });
    });
    act(() => {
      state.toggle(true);
    });
    await Promise.resolve();
    expect(saveDeclaration).toHaveBeenCalledTimes(0);
    upload.resolve(undefined);
    await settled();
    expect(order).toEqual(['confirm', 'declaration:5']);
    expect(saveDeclaration).toHaveBeenCalledWith(CODE, 'photo', {
      version: 5,
      textVersion: 1,
      lang: 'en',
      ticked: true,
    });
    expect(page.versionOf()).toBe(6);
  });

  it('TC-R1-60-68 (hook) the checkbox and the hook act with no console call', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    for (const lang of ['en', 'bn'] as const) {
      render(
        createElement(DeclarationCheckbox, {
          lang,
          id: 'rb-upload-signature-declaration',
          label: t(lang, DECLARATION_TEXTS.signature.textKey as MessageKey),
          hintId: 'rb-upload-signature-hint',
          enabled: false,
          checked: false,
          onChange: () => undefined,
        }),
      );
      saveDeclaration.mockResolvedValueOnce({ status: 'failed' });
      render(createElement(Host, { view: draftView(CODE, { version: 2 }), lang }));
      act(() => {
        state.toggle(true);
      });
      await settled();
      cleanup();
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('the upload step in the stepper', () => {
  function complete(changes: Partial<DraftView>): DraftView {
    const view = draftView(CODE);
    return draftView(CODE, {
      sections: view.form.sections.map((section) => ({ id: section.id, state: 'complete' })),
      files: view.files.map((file) => ({
        ...file,
        state: 'checked' as const,
        sizeBytes: 20000,
        contentType: 'image/jpeg',
      })),
      ...changes,
    });
  }
  const step4 = (view: DraftView, current = 'uploads') => stepperStepsOf(view, current, 'en')[3];
  const step5 = (view: DraftView) => stepperStepsOf(view, 'uploads', 'en')[4];

  it('TC-R1-60-69 the upload step needs the declarations in the stepper', () => {
    // (a) all files checked, no declaration.
    const a = complete({ declarations: {} });
    expect(step4(a)?.state).toBe('inProgress');
    expect(stateOf(a, 'uploads')).toBe('incomplete');
    expect(step5(a)?.state).toBe('locked');

    // (b) both declarations at the current text version.
    const both = { photo: stored('photo'), signature: stored('signature') };
    const b = complete({ declarations: both });
    expect(step4(b)?.state).toBe('completed');
    expect(stateOf(b, 'uploads')).toBe('complete');
    // R1-16: each step complete opens "Preview and submit" (it is not current here).
    expect(step5(b)?.state).toBe('notStarted');

    // (c) the photo text has a new version: the stored tick is old.
    const texts = { ...DECLARATION_TEXTS, photo: { ...DECLARATION_TEXTS.photo, textVersion: 2 } };
    expect(stateOf(b, 'uploads', texts)).toBe('incomplete');
    expect(tickedOf(b, 'photo', texts)).toBe(false);
    expect(tickedOf(b, 'signature', texts)).toBe(true);
    const c = complete({ declarations: { ...both, photo: stored('photo', 0) } });
    expect(step4(c)?.state).toBe('inProgress');
    expect(step5(c)?.state).toBe('locked');

    // Only 1 declaration.
    expect(stateOf(complete({ declarations: { photo: stored('photo') } }), 'uploads')).toBe(
      'incomplete',
    );

    // No file and no declaration: notStarted when it is not current.
    const view = draftView(CODE);
    const none = draftView(CODE, {
      sections: view.form.sections.map((section) => ({ id: section.id, state: 'complete' })),
    });
    expect(stateOf(none, 'uploads')).toBe('not_started');
    expect(step4(none, 'personal')?.state).toBe('notStarted');
    expect(step4(none)?.state).toBe('inProgress');
    expect(step5(none)?.state).toBe('locked');
    // A declaration with no file: incomplete.
    const declaredOnly = draftView(CODE, { declarations: { signature: stored('signature') } });
    expect(stateOf(declaredOnly, 'uploads')).toBe('incomplete');
  });
});
