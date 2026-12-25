// The data of the dashboard and the next action (R1-97 Task B1): the 4 requests of the page, each
// with its own result, and 1 draft read for the draft of the next action. `fetch` and the timers
// are false. Each test gets a new module, so no copy of the public drives of another test stays.
import type { DraftView, SectionState } from '@prb/application/form';
import type { DriveListItem } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { t, type Lang } from '@prb/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '../components/dashboard/data.js';
import { currentSectionOf, stepperStepsOf } from '../components/apply/steps.js';
import { sectionHref } from '../lib/drive-paths.js';
import { declaredBoth, draftView, driveItem } from './apply-fixtures.js';
import { C3 } from './home-fixtures.js';
import { END, publicAnswerAt } from './public-drives-fixtures.js';

const TOKEN = 'a'.repeat(43);
const ORIGIN = 'http://127.0.0.1:3104';
const PROFILE = '/candidate/v1/profile';
const APPLICATIONS = '/candidate/v1/applications';
const DRIVES = '/candidate/v1/drives';
const PUBLIC = '/candidate/v1/public/drives';
const draftPath = (code: string) => `/candidate/v1/drives/${code}/application`;

const KP = 'kp_cons_2024';
const SI = 'wbp_si_2024';
const WC = 'wbp_cons_2024';

const ALL_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

const { nextActionOf } = await import('../components/dashboard/next-action.js');

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type Reply = (init: RequestInit | undefined) => Promise<Response>;

const ok =
  (body: unknown, status = 200): Reply =>
  () =>
    Promise.resolve(answer(status, body));

const after =
  (ms: number, body: unknown): Reply =>
  () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer(200, body));
      }, ms);
    });

/** As the real `fetch`: no answer, and it rejects when the signal of the caller stops it. */
const never: Reply = (init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(init.signal?.reason as Error);
    });
  });

function profile(complete: string[] = ALL_SECTIONS, pending: string[] = []) {
  // The private values of the real answer: the data for the screen must not have them.
  return {
    version: 1,
    personal: { name: 'ANANYA MONDAL', fatherName: 'SUBRATA MONDAL', dateOfBirth: '1995-06-15' },
    contact: { mobile: '9876500001', email: 'ananya@example.org' },
    completeSections: complete,
    pendingSections: pending,
  };
}

function row(code: string, changes: Partial<ApplicationListItem> = {}): ApplicationListItem {
  return {
    driveCode: code,
    names: { en: code, bn: code },
    applicationNo: null,
    state: 'draft',
    paymentState: null,
    changedAt: '2024-03-10T06:00:00.000Z',
    nextAction: { kind: 'continue', href: `/drives/${code}/apply` },
    ...changes,
  };
}

function complete(code: string, edit?: string): ApplicationListItem {
  const href = `/drives/${code}/apply?section=submitted`;
  return row(code, {
    state: 'submitted',
    paymentState: 'not_required',
    applicationNo: 'WC000001',
    nextAction: edit === undefined ? { kind: 'download', href } : { kind: 'download', href, edit },
  });
}

/** A draft view with `count` form sections, `done` of them complete. */
function viewWith(count: number, done: number, uploads: boolean): DraftView {
  const view = draftView(WC);
  const first = view.form.sections[0];
  if (first === undefined) throw new Error('the form has no section');
  const sections = Array.from({ length: count }, (_, i) => ({
    ...first,
    id: `part_${String(i + 1)}`,
    title: { en: `Part ${String(i + 1)}`, bn: `অংশ ${String(i + 1)}` },
  }));
  const fields = view.form.fields.map((field) => ({ ...field, section: 'part_1' }));
  const stateAt = (i: number): SectionState =>
    i < done ? 'complete' : i === done ? 'incomplete' : 'not_started';
  return {
    ...view,
    form: { ...view.form, sections, fields },
    sections: sections.map((section, i) => ({ id: section.id, state: stateAt(i) })),
    ...(uploads
      ? {
          files: view.files.map((file) => ({ ...file, state: 'checked' as const })),
          declarations: declaredBoth(),
        }
      : {}),
  };
}

const DRIVE_ITEMS: DriveListItem[] = [driveItem(KP), driveItem(WC), driveItem(SI)];

type Parts = Omit<DashboardData, 'draft'>;

function parts(changes: Partial<Parts> = {}): Parts {
  return {
    profile: {
      status: 'ok',
      value: { complete: 5, total: 5, firstMissing: null, pending: false },
    },
    applications: { status: 'ok', value: [] },
    drives: { status: 'ok', value: DRIVE_ITEMS },
    clock: { status: 'ok', value: { nowMs: Date.parse(C3), drives: publicAnswerAt(C3).drives } },
    ...changes,
  };
}

describe('the data of the dashboard', () => {
  const replies = new Map<string, Reply>();
  const fetchMock = vi.fn<typeof fetch>();
  const timeouts: number[] = [];
  let load: (token: string | undefined, lang: Lang) => Promise<DashboardData | 'unauthorized'>;

  /** The lines of the log since the last call, each without its time. */
  let lines: string[];
  const logged = () =>
    lines.splice(0).map((line) => {
      const { time, ...rest } = JSON.parse(line) as Record<string, unknown>;
      expect(time).toEqual(expect.any(String));
      return rest;
    });

  const calls = () => fetchMock.mock.calls.map(([url]) => (url as string).slice(ORIGIN.length));

  /** The result, with the timers moved on by `ms`. */
  async function run(ms = 0, lang: Lang = 'en'): Promise<DashboardData | 'unauthorized'> {
    const settled = vi.fn<(data: DashboardData | 'unauthorized') => void>();
    const failed = vi.fn<(error: unknown) => void>();
    void load(TOKEN, lang).then(settled, failed);
    await vi.advanceTimersByTimeAsync(ms);
    expect(failed).not.toHaveBeenCalled();
    expect(settled).toHaveBeenCalledOnce();
    return settled.mock.calls[0]?.[0] ?? 'unauthorized';
  }

  async function dataOf(ms = 0, lang: Lang = 'en'): Promise<DashboardData> {
    const data = await run(ms, lang);
    if (data === 'unauthorized') throw new Error('unauthorized');
    return data;
  }

  /** Good answers: 1 draft of wbp_si_2024 at C3. */
  function good(): void {
    replies.clear();
    replies.set(PROFILE, ok(profile()));
    replies.set(APPLICATIONS, ok({ applications: [row(SI)] }));
    replies.set(DRIVES, ok({ drives: DRIVE_ITEMS }));
    replies.set(PUBLIC, ok(publicAnswerAt(C3)));
    for (const code of [KP, SI, WC]) replies.set(draftPath(code), ok(draftView(code)));
  }

  /** A new module: the copy of the public drives is empty. */
  async function fresh(): Promise<void> {
    vi.resetModules();
    fetchMock.mockClear();
    timeouts.length = 0;
    ({ loadDashboard: load } = await import('../components/dashboard/data.js'));
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubEnv('CANDIDATE_API_URL', ORIGIN);
    vi.stubGlobal('fetch', fetchMock);
    // The real AbortSignal.timeout has its own clock: this one uses the false timers.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      timeouts.push(ms);
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort(new DOMException('time-out', 'TimeoutError'));
      }, ms);
      return controller.signal;
    });
    lines = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    fetchMock.mockImplementation((url, init) => {
      const reply = replies.get((url as string).slice(ORIGIN.length));
      return reply === undefined
        ? Promise.reject(new Error(`no answer for ${url as string}`))
        : reply(init);
    });
    good();
    await fresh();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('TC-R1-97-45 the progress comes from the drive file', async () => {
    const cases: [number, number, boolean, string][] = [
      // sections, complete sections, uploads complete, the next step
      [1, 0, false, 'part_1'],
      [1, 1, false, 'uploads'],
      [1, 1, true, 'preview'],
      [3, 0, false, 'part_1'],
      [3, 2, false, 'part_3'],
      [3, 2, true, 'part_3'],
      [3, 3, false, 'uploads'],
      [3, 3, true, 'preview'],
      [5, 4, false, 'part_5'],
      [5, 5, true, 'preview'],
    ];
    for (const lang of ['en', 'bn'] as const) {
      for (const [count, done, uploads, next] of cases) {
        const name = `${lang} ${String(count)} ${String(done)} ${String(uploads)}`;
        const view = viewWith(count, done, uploads);
        replies.set(draftPath(SI), ok({ ...view, driveCode: SI }));
        const { draft } = await dataOf(0, lang);
        const steps = stepperStepsOf(view, currentSectionOf(view, undefined), lang);
        expect(draft, name).toStrictEqual({
          status: 'ok',
          value: {
            driveCode: SI,
            done: done + (uploads ? 1 : 0),
            total: count + 2,
            nextLabel: steps.find((step) => step.current === true)?.name,
            nextHref: sectionHref(SI, next, lang),
          },
        });
        expect(
          steps.filter((step) => step.state === 'completed'),
          name,
        ).toHaveLength(done + (uploads ? 1 : 0));
      }
    }
    const { draft } = await dataOf(0, 'bn');
    expect(draft?.status === 'ok' ? draft.value.nextLabel : '').toBe(t('bn', 'apply.step.preview'));
  });

  it('TC-R1-97-46 the draft that closes first, with 1 draft request', async () => {
    replies.set(APPLICATIONS, ok({ applications: [row(SI), row(KP)] }));
    const atC3 = await dataOf();
    expect(nextActionOf(atC3)).toStrictEqual({ kind: 'draft', driveCode: KP });
    expect(atC3.draft).toMatchObject({ status: 'ok', value: { driveCode: KP } });
    // The other draft stays in the list.
    expect(atC3.applications).toMatchObject({ value: [{ driveCode: SI }, { driveCode: KP }] });
    expect(calls().filter((path) => path.endsWith('/application'))).toStrictEqual([draftPath(KP)]);

    // END: the API gives no action for the draft of the closed drive.
    replies.set(
      APPLICATIONS,
      ok({ applications: [row(SI), row(KP, { nextAction: { kind: 'none' } })] }),
    );
    replies.set(DRIVES, ok({ drives: [driveItem(WC), driveItem(SI)] }));
    replies.set(PUBLIC, ok(publicAnswerAt(END)));
    await fresh();
    const atEnd = await dataOf();
    expect(nextActionOf(atEnd)).toStrictEqual({ kind: 'draft', driveCode: SI });
    expect(calls().filter((path) => path.endsWith('/application'))).toStrictEqual([draftPath(SI)]);
  });

  it('TC-R1-97-46 (no draft) sends no draft request', async () => {
    replies.set(APPLICATIONS, ok({ applications: [complete(SI)] }));
    const data = await dataOf();
    expect(data.draft).toBeNull();
    expect(calls().sort()).toStrictEqual([APPLICATIONS, DRIVES, PROFILE, PUBLIC].sort());
  });

  it.each([
    ['profile', PROFILE],
    ['applications', APPLICATIONS],
    ['drives', DRIVES],
    ['clock', PUBLIC],
    ['draft', draftPath(SI)],
  ] as const)(
    'TC-R1-97-54 (data) a failed request makes only the part %s fail',
    async (part, path) => {
      const failures: [string, Reply][] = [
        ['500', ok({ error: 'internal_error' }, 500)],
        ['another form', ok({ other: 1 })],
        ['null', ok(null)],
        ['no JSON', () => Promise.resolve(new Response('<b>x</b>', { status: 200 }))],
        ['network error', () => Promise.reject(new TypeError('fetch failed'))],
        ['time-out', never],
      ];
      const keys = ['profile', 'applications', 'drives', 'clock'] as const;
      for (const [name, failure] of failures) {
        replies.set(path, failure);
        const data = await dataOf(4000);
        expect(
          keys.map((key) => [key, data[key].status]),
          name,
        ).toStrictEqual(keys.map((key) => [key, key === part ? 'failed' : 'ok']));
        // With no applications, no draft is known.
        expect(data.draft?.status, name).toBe(
          part === 'applications' ? undefined : part === 'draft' ? 'failed' : 'ok',
        );
        if (part === 'applications') {
          expect(['start', 'adverts']).not.toContain(nextActionOf(data).kind);
        }
      }
    },
  );

  it('TC-R1-97-54 (data) a draft that the API does not give is a failed part', async () => {
    const refusals: [number, unknown][] = [
      [404, { error: 'draft_not_found' }],
      [409, { error: 'profile_incomplete', missingSections: ['address'] }],
      [503, { error: 'drive_unavailable' }],
    ];
    for (const [status, body] of refusals) {
      replies.set(draftPath(SI), ok(body, status));
      expect((await dataOf()).draft, String(status)).toStrictEqual({ status: 'failed' });
    }
  });

  it('TC-R1-97-54 (data) all requests fail: no throw, and no next action', async () => {
    replies.clear();
    const data = await dataOf();
    const failed = { status: 'failed' };
    expect(data).toStrictEqual({
      profile: failed,
      applications: failed,
      drives: failed,
      clock: failed,
      draft: null,
    });
    expect(nextActionOf(data)).toStrictEqual({ kind: 'none' });
  });

  it.each([
    ['profile', PROFILE],
    ['applications', APPLICATIONS],
    ['drives', DRIVES],
    ['draft', draftPath(SI)],
    ['edit', `${draftPath(WC)}/edit`],
  ] as const)(
    'TC-R1-97-54 (log) a failed request of the part %s writes 1 line with a code and no value',
    async (part, path) => {
      if (part === 'edit') {
        replies.set(APPLICATIONS, ok({ applications: [complete(WC, editHref(WC))] }));
        replies.set(editPath(WC), ok(editAnswer(1)));
      }
      await dataOf();
      expect(logged()).toStrictEqual([]);
      const failures: [Reply, string][] = [
        [ok({ error: 'ANANYA MONDAL' }, 500), 'candidate_api_500'],
        [ok({ other: 'ANANYA MONDAL' }), 'candidate_api_bad_answer'],
        [
          () => Promise.resolve(new Response('<b>ANANYA MONDAL</b>', { status: 200 })),
          'candidate_api_bad_answer',
        ],
        [() => Promise.reject(new TypeError('fetch failed')), 'candidate_api_network'],
        [never, 'candidate_api_timeout'],
      ];
      for (const [failure, code] of failures) {
        replies.set(path, failure);
        await dataOf(4000);
        expect(logged(), code).toStrictEqual([{ event: 'dashboard_part_failed', part, code }]);
      }
    },
  );

  it('TC-R1-97-54 (log) an answer with no draft or no edit writes its status; a 401 writes nothing', async () => {
    replies.set(draftPath(SI), ok({ error: 'drive_unavailable' }, 503));
    await dataOf();
    expect(logged()).toStrictEqual([
      { event: 'dashboard_part_failed', part: 'draft', code: 'unavailable' },
    ]);
    replies.set(draftPath(SI), ok({ error: 'unauthorized' }, 401));
    expect(await run()).toBe('unauthorized');
    expect(logged()).toStrictEqual([]);

    replies.set(APPLICATIONS, ok({ applications: [complete(WC, editHref(WC))] }));
    replies.set(editPath(WC), ok({ error: 'drive_unavailable' }, 503));
    await dataOf();
    expect(logged()).toStrictEqual([
      { event: 'dashboard_part_failed', part: 'edit', code: 'unavailable' },
    ]);
  });

  it('TC-R1-97-54 (data) each session request stops after 4 s', async () => {
    await dataOf();
    expect(timeouts).toStrictEqual([4000, 4000, 4000, 4000]);
  });

  /** The answer of the edit route: only its counts matter here. */
  function editAnswer(editsLeft: number) {
    return {
      applicationNo: 'WC000001',
      version: 2 - editsLeft,
      window: 'open',
      held: false,
      cancelled: false,
      editsUsed: 1 - editsLeft,
      editsLeft,
      maxEdits: 1,
      fields: [],
      categoryChanges: [],
      uploads: [],
      view: draftView(WC),
    };
  }
  const editPath = (code: string) => `${draftPath(code)}/edit`;
  const editHref = (code: string) => `/drives/${code}/apply?section=edit`;

  it('TC-R1-97-53 (data) an application with no edit left has no edit link', async () => {
    replies.set(
      APPLICATIONS,
      ok({ applications: [complete(WC, editHref(WC)), complete(SI, editHref(SI))] }),
    );
    // The list gives the link while the window is open: the edit route has the count.
    replies.set(editPath(WC), ok(editAnswer(0)));
    replies.set(editPath(SI), ok(editAnswer(1)));
    const one = await dataOf();
    expect(nextActionOf(one)).toStrictEqual({ kind: 'edit', href: editHref(SI) });
    expect(JSON.stringify(one.applications)).not.toContain(editHref(WC));
    expect(JSON.stringify(one)).not.toContain('birth_date');

    replies.set(editPath(SI), ok(editAnswer(0)));
    const none = await dataOf();
    expect(nextActionOf(none)).toStrictEqual({ kind: 'start', driveCode: KP });
    expect(JSON.stringify(none.applications)).not.toContain('section=edit');
  });

  it('TC-R1-97-53 (data) the edit requests stop at the first application with an edit left', async () => {
    replies.set(
      APPLICATIONS,
      ok({ applications: [WC, SI, KP].map((code) => complete(code, editHref(code))) }),
    );
    replies.set(editPath(WC), ok(editAnswer(0)));
    replies.set(editPath(SI), ok(editAnswer(1)));
    expect(nextActionOf(await dataOf())).toStrictEqual({ kind: 'edit', href: editHref(SI) });
    // Each request reads a drive database, and the page needs only the link of the next action.
    expect(calls().filter((path) => path.endsWith('/edit'))).toStrictEqual([
      editPath(WC),
      editPath(SI),
    ]);
  });

  it('TC-R1-97-53 (data) a failed edit request keeps the link; a 401 ends the page', async () => {
    replies.set(APPLICATIONS, ok({ applications: [complete(WC, editHref(WC))] }));
    for (const failure of [ok({ error: 'internal_error' }, 500), ok({ other: 1 }), never]) {
      replies.set(editPath(WC), failure);
      expect(nextActionOf(await dataOf(4000))).toStrictEqual({ kind: 'edit', href: editHref(WC) });
    }
    replies.set(editPath(WC), ok({ error: 'unauthorized' }, 401));
    expect(await run()).toBe('unauthorized');
  });

  it('TC-R1-97-53 (data) no edit request when the next action is not the edit', async () => {
    replies.set(APPLICATIONS, ok({ applications: [row(SI), complete(WC, editHref(WC))] }));
    await dataOf();
    expect(calls().filter((path) => path.endsWith('/edit'))).toStrictEqual([]);
  });

  it('TC-R1-97-55 a 401 of 1 session request gives unauthorized', async () => {
    for (const path of [PROFILE, APPLICATIONS, DRIVES, draftPath(SI)]) {
      good();
      replies.set(path, ok({ error: 'unauthorized' }, 401));
      expect(await run(), path).toBe('unauthorized');
    }
    // Also with a failure of another request.
    good();
    replies.set(PROFILE, ok({ error: 'unauthorized' }, 401));
    replies.set(DRIVES, ok({ error: 'internal_error' }, 500));
    expect(await run()).toBe('unauthorized');
  });

  it('TC-R1-97-55 (no session) calls nothing', async () => {
    expect(await load(undefined, 'en')).toBe('unauthorized');
    expect(await load('', 'en')).toBe('unauthorized');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-97-55 (time) the requests start together: 1 s for each answer needs less than 2.5 s', async () => {
    replies.set(PROFILE, after(1000, profile()));
    replies.set(APPLICATIONS, after(1000, { applications: [row(SI)] }));
    replies.set(DRIVES, after(1000, { drives: DRIVE_ITEMS }));
    replies.set(PUBLIC, after(1000, publicAnswerAt(C3)));
    replies.set(draftPath(SI), after(1000, draftView(SI)));
    const data = await dataOf(2499);
    expect(data.draft?.status).toBe('ok');
  });

  it('TC-R1-97-47 (data) the profile part has only counts and the first section that is not complete', async () => {
    const cases: [string[], string[], unknown][] = [
      [['contact'], [], { complete: 1, total: 5, firstMissing: 'personal', pending: false }],
      [
        ['personal', 'contact', 'address'],
        [],
        { complete: 3, total: 5, firstMissing: 'education', pending: false },
      ],
      [ALL_SECTIONS, [], { complete: 5, total: 5, firstMissing: null, pending: false }],
      // As the profile page: a pending section does not count as complete.
      [
        ALL_SECTIONS,
        ['education'],
        { complete: 4, total: 5, firstMissing: 'education', pending: true },
      ],
    ];
    for (const [sections, pending, value] of cases) {
      replies.set(PROFILE, ok(profile(sections, pending)));
      expect((await dataOf()).profile).toStrictEqual({ status: 'ok', value });
    }
  });

  it('TC-R1-97-57 (data) no value of the profile or of the draft is in the data', async () => {
    const text = JSON.stringify(await dataOf());
    for (const value of [
      'MONDAL',
      '1995-06-15',
      '9876500001',
      'ananya@example.org',
      'birth_date',
    ]) {
      expect(text, value).not.toContain(value);
    }
  });
});

describe('the next action', () => {
  const incomplete: Parts['profile'] = {
    status: 'ok',
    value: { complete: 3, total: 5, firstMissing: 'education', pending: false },
  };
  const applications = (...value: ApplicationListItem[]): Parts['applications'] => ({
    status: 'ok',
    value,
  });
  const failed = { status: 'failed' } as const;
  const EDIT = `/drives/${WC}/apply?section=edit`;

  it('TC-R1-97-46 (order) draft, profile, edit, start, advertisements', () => {
    const all = applications(row(SI), complete(WC, EDIT));
    expect(nextActionOf(parts({ profile: incomplete, applications: all }))).toStrictEqual({
      kind: 'draft',
      driveCode: SI,
    });
    const edit = applications(complete(WC, EDIT));
    expect(nextActionOf(parts({ profile: incomplete, applications: edit }))).toStrictEqual({
      kind: 'profile',
      section: 'education',
    });
    expect(nextActionOf(parts({ applications: edit }))).toStrictEqual({ kind: 'edit', href: EDIT });
    // The first drive that can start and has no application.
    expect(nextActionOf(parts({ applications: applications(complete(KP)) }))).toStrictEqual({
      kind: 'start',
      driveCode: WC,
    });
    const closed: Parts['drives'] = {
      status: 'ok',
      value: DRIVE_ITEMS.map((item) => ({ ...item, canStart: false })),
    };
    expect(nextActionOf(parts({ drives: closed }))).toStrictEqual({ kind: 'adverts' });
    expect(nextActionOf(parts({ drives: failed }))).toStrictEqual({ kind: 'adverts' });
  });

  it('TC-R1-97-46 (last date) the last date comes from the clock, or from the drives', () => {
    const drafts = applications(row(SI), row(WC), row(KP));
    const first = { kind: 'draft', driveCode: KP };
    expect(nextActionOf(parts({ applications: drafts }))).toStrictEqual(first);
    expect(nextActionOf(parts({ applications: drafts, clock: failed }))).toStrictEqual(first);
    expect(nextActionOf(parts({ applications: drafts, drives: failed }))).toStrictEqual(first);
    // No last date is known: the first draft of the answer.
    expect(
      nextActionOf(parts({ applications: drafts, drives: failed, clock: failed })),
    ).toStrictEqual({ kind: 'draft', driveCode: SI });
  });

  it('TC-R1-97-54 (next action) with no applications: the profile or nothing, never a new application', () => {
    expect(nextActionOf(parts({ applications: failed }))).toStrictEqual({ kind: 'none' });
    expect(nextActionOf(parts({ applications: failed, profile: incomplete }))).toStrictEqual({
      kind: 'profile',
      section: 'education',
    });
  });
});
