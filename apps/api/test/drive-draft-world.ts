// The world of the API tests of the configuration drafts (R1-108): the publish world of R1-29 with
// the fixtures of the test-case file. R is kp_cons_2024 version 1 of the world. D1, D2 and DS1 are
// made through the API by SA1. Before each test: no draft, and no drive that is not in `G`.
import { randomUUID } from 'node:crypto';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import type { SeatMatrixInput } from '@prb/drive-config/draft';
import { CODE, SM1_VIEW, editedVersionFiles, seatMatrixEdit } from '@prb/drive-config/test-support';
import type { JsonObject } from '@prb/drive-config/test-support';
import { accountTestEnv, notifyTestEnv } from '@prb/testing';
import type request from 'supertest';
import { beforeEach, expect } from 'vitest';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import { SESSION_COOKIE } from '../src/account/session/session.store.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type {
  DraftBody,
  DraftCheckBody,
  DraftResultsBody,
  SaveBasicDto,
  StartDraftDto,
} from '../src/drive-draft/drive-draft.dto.js';
import { LogCapture } from './helpers.js';
import {
  COMMITTED,
  usePublishWorld,
  type PublishName,
  type PublishSnapshot,
  type PublishWorld,
} from './publish-world.js';
import type { Row, SendOptions, Server } from './staff-world.js';

export const DRAFTS = '/admin/v1/drive-drafts';
export const draftOf = (id: string): string => `${DRAFTS}/${id}`;
export const checkOf = (id: string): string => `${draftOf(id)}/check`;
export const basicOf = (id: string): string => `${draftOf(id)}/basic`;
export const discardOf = (id: string): string => `${draftOf(id)}/discard`;
export const matrixOf = (id: string): string => `${draftOf(id)}/seat-matrix`;
export const resultsOf = (id: string): string => `${draftOf(id)}/results`;
export const acceptOf = (id: string): string => `${resultsOf(id)}/accept`;
export const sendOf = (id: string): string => `${draftOf(id)}/send`;
export const cancelOf = (id: string): string => `${sendOf(id)}/cancel`;
export const nextVersionOf = (id: string): string => `${draftOf(id)}/next-version`;

export const NEW_CODE = 'kp_cons_2027';
export const SEAT_CODE = 'kp_si_2023';
// An ID with the form of a draft ID and no row.
export const NO_ID = '00000000-0000-4000-8000-000000000000';

const CENTRAL = 'prb_central';

// The body of a start as a plain object.
export type StartBody = Pick<StartDraftDto, keyof StartDraftDto>;
// The body of a save without the revision.
export type Change = Omit<SaveBasicDto, 'revision'>;

// Registers the hooks of the test file (on the hooks of usePublishWorld).
export function useDraftWorld(): () => PublishWorld {
  const world = usePublishWorld();
  beforeEach(async () => {
    // The drives that a test of this item added. The codes t_... are the drives of `G`.
    await world().pg.guardOff(CENTRAL, async (c) => {
      await c.query(
        "delete from public.drive_config_test_set where drive_code not like 't\\_%' and drive_code <> all($1)",
        [COMMITTED],
      );
      await c.query(
        "delete from public.drive_config_version where drive_code not like 't\\_%' and drive_code <> all($1)",
        [COMMITTED],
      );
      await c.query(
        "delete from public.drive_database where drive_code not like 't\\_%' and drive_code <> all($1)",
        [COMMITTED],
      );
    });
  });
  return world;
}

export function startBody(change: Partial<StartBody> = {}): StartBody {
  return { sourceDrive: CODE, sourceVersion: 1, driveCode: NEW_CODE, ...change };
}

export function start(
  w: PublishWorld,
  body: object,
  name: PublishName = 'SA1',
): Promise<request.Response> {
  return w.send(name, 'post', DRAFTS, { body });
}

// A start that must give 201.
export async function started(
  w: PublishWorld,
  change: Partial<StartDraftDto> = {},
  name: PublishName = 'SA1',
): Promise<DraftBody> {
  const res = await start(w, startBody(change), name);
  expect(res.status, res.text).toBe(201);
  return res.body as DraftBody;
}

export const d1 = (w: PublishWorld): Promise<DraftBody> => started(w);
export const d2 = (w: PublishWorld): Promise<DraftBody> => started(w, { driveCode: CODE });

// S1 is version 2 of kp_si_2023 with the posts and the seat matrix of SM1.
export async function ds1(w: PublishWorld): Promise<DraftBody> {
  await w.recordEdited(SEAT_CODE, 2, seatMatrixEdit);
  return started(w, { sourceDrive: SEAT_CODE, sourceVersion: 2, driveCode: 'kp_si_2027' });
}

export async function getDraft(
  w: PublishWorld,
  id: string,
  name: PublishName = 'SA1',
): Promise<DraftBody> {
  const res = await w.send(name, 'get', draftOf(id));
  expect(res.status, res.text).toBe(200);
  return res.body as DraftBody;
}

export async function checked(w: PublishWorld, id: string): Promise<DraftCheckBody> {
  const res = await w.send('SA1', 'get', checkOf(id));
  expect(res.status, res.text).toBe(200);
  return res.body as DraftCheckBody;
}

// `path: code` of each error of a check.
export const found = (body: DraftCheckBody): string[] =>
  body.errors.map((error) => `${error.path}: ${error.code}`);

export function save(
  w: PublishWorld,
  id: string,
  body: object,
  name: PublishName = 'SA1',
  options: SendOptions = {},
): Promise<request.Response> {
  return w.send(name, 'post', basicOf(id), { ...options, body });
}

export function discard(
  w: PublishWorld,
  id: string,
  body: object,
  name: PublishName = 'SA1',
  options: SendOptions = {},
): Promise<request.Response> {
  return w.send(name, 'post', discardOf(id), { ...options, body });
}

// The matrix of a view as the page sends it: each cell and each kind. `none`: the value of a kind or
// of a gender with no seat.
export function matrixInput(view = SM1_VIEW, none: 0 | null = 0): SeatMatrixInput {
  const seats = (value: number): number | null => (value === 0 ? none : value);
  return {
    kinds: view.horizontalKinds.map(({ code, names: text }) => ({
      code,
      nameEn: text.en,
      nameBn: text.bn,
    })),
    posts: view.posts.map(({ post, byGender, cells }) => ({
      post,
      split: byGender !== null,
      cells: Object.entries(cells).map(([category, cell]) => ({
        category,
        seats: cell.seats,
        horizontal: view.horizontalKinds.map(({ code }) => ({
          kind: code,
          seats: seats(cell.horizontal[code] ?? 0),
        })),
        gender:
          cell.byGender === null
            ? null
            : {
                M: seats(cell.byGender.M),
                F: seats(cell.byGender.F),
                T: seats(cell.byGender.T),
              },
      })),
    })),
  };
}

export function saveMatrix(
  w: PublishWorld,
  id: string,
  body: object,
  name: PublishName = 'SA1',
  options: SendOptions = {},
): Promise<request.Response> {
  return w.send(name, 'post', matrixOf(id), { ...options, body });
}

export function accept(
  w: PublishWorld,
  id: string,
  body: object,
  name: PublishName = 'SA1',
): Promise<request.Response> {
  return w.send(name, 'post', acceptOf(id), { body });
}

// The send needs a second factor of the last 300 s: the login of w.cookie gives it.
export function sendDraft(
  w: PublishWorld,
  id: string,
  body: object,
  name: PublishName = 'SA1',
): Promise<request.Response> {
  return w.send(name, 'post', sendOf(id), { body });
}

// A send that must give 200. The answer has the request.
export async function sent(
  w: PublishWorld,
  draft: DraftBody,
  name: PublishName = 'SA1',
): Promise<DraftBody & { request: NonNullable<DraftBody['request']> }> {
  const { id, revision } = draft;
  const res = await sendDraft(w, id, { revision, reason: 'Order 12/2026' }, name);
  expect(res.status, res.text).toBe(200);
  const body = res.body as DraftBody;
  if (body.request === null) throw new Error('no request in the answer');
  return { ...body, request: body.request };
}

export function cancelSend(
  w: PublishWorld,
  id: string,
  requestId: string,
  name: PublishName = 'SA1',
): Promise<request.Response> {
  return w.send(name, 'post', cancelOf(id), { body: { requestId } });
}

export function nextVersion(
  w: PublishWorld,
  id: string,
  revision: number,
  name: PublishName = 'SA1',
): Promise<request.Response> {
  return w.send(name, 'post', nextVersionOf(id), { body: { revision } });
}

// The requests to record a version, read as the superuser.
export function requestRows(w: PublishWorld): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select * from public.drive_config_record_request order by requested_at, id',
        )
      ).rows,
  );
}

// The changed results of a draft.
export async function results(
  w: PublishWorld,
  id: string,
  name: PublishName = 'SA1',
): Promise<DraftResultsBody> {
  const res = await w.send(name, 'get', resultsOf(id));
  expect(res.status, res.text).toBe(200);
  return res.body as DraftResultsBody;
}

export const idsOf = ({ changed }: Pick<DraftResultsBody, 'changed'>): string[] =>
  (changed ?? []).map(({ id }) => id);

// A draft with its present revision: each save must give 200.
export interface Editor {
  id: string;
  body: DraftBody; // the last answer
  save(change: Change, name?: PublishName): Promise<DraftBody>;
  saveMatrix(matrix: SeatMatrixInput, name?: PublishName): Promise<DraftBody>;
  // Accepts the given candidates, or all open changes.
  accept(ids?: string[], name?: PublishName): Promise<DraftBody>;
  check(): Promise<DraftCheckBody>;
  // The stored configuration tree, read as the superuser.
  tree(): Promise<JsonObject>;
}

export function editor(w: PublishWorld, draft: DraftBody): Editor {
  const next = (res: request.Response, part: string): DraftBody => {
    expect(res.status, `${part} ${res.text}`).toBe(200);
    const body = res.body as DraftBody;
    expect(body.revision).toBe(self.body.revision + 1);
    self.body = body;
    return body;
  };
  const self: Editor = {
    id: draft.id,
    body: draft,
    async save(change, name = 'SA1') {
      const { revision } = self.body;
      return next(await save(w, draft.id, { revision, ...change }, name), change.part);
    },
    async saveMatrix(matrix, name = 'SA1') {
      const { revision } = self.body;
      return next(await saveMatrix(w, draft.id, { revision, ...matrix }, name), 'seatMatrix');
    },
    async accept(ids, name = 'SA1') {
      const { revision } = self.body;
      const candidateIds = ids ?? idsOf(await results(w, draft.id));
      const body = { revision, reason: 'Order 12/2026', candidateIds };
      return next(await accept(w, draft.id, body, name), 'accept');
    },
    check: () => checked(w, draft.id),
    tree: () => treeOf(w, draft.id),
  };
  return self;
}

export const names = (nameEn: string, nameBn = 'কনস্টেবল', advertisementNo = 'KPC/2027-01') =>
  ({ part: 'names', names: { nameEn, nameBn, advertisementNo } }) satisfies Change;

// The fees of the draft with this application fee in the row fee_full.
export function fullFee(
  body: DraftBody,
  paise: number,
  esahaj: Partial<NonNullable<Change['fees']>['esahaj']> = {},
): Change {
  const { esahaj: own, feeRows } = body.basic;
  return {
    part: 'fees',
    fees: {
      esahaj: { enabled: own.enabled, chargePaise: own.chargePaise ?? 0, ...esahaj },
      rows: feeRows.map((row) => ({
        id: row.id,
        applicationFee: row.id === 'fee_full' ? paise : (row.applicationFee ?? 0),
        processingCharge: row.processingCharge ?? 0,
      })),
    },
  };
}

// The dates of the draft with a change.
export function dates(body: DraftBody, change: Partial<NonNullable<Change['dates']>>): Change {
  const { opensAt, closesAt, ageReferenceDate } = body.basic;
  return { part: 'dates', dates: { opensAt, closesAt, ageReferenceDate, ...change } };
}

export interface DraftRows {
  drafts: Row[];
  testSets: Row[];
  writers: Row[];
}

// The rows of the 3 draft tables, read as the superuser.
export function draftRows(w: PublishWorld): Promise<DraftRows> {
  return w.central(async (c) => ({
    drafts: (await c.query<Row>('select * from public.drive_config_draft order by created_at, id'))
      .rows,
    testSets: (
      await c.query<Row>('select * from public.drive_config_draft_test_set order by draft_id')
    ).rows,
    writers: (
      await c.query<Row>(
        'select * from public.drive_config_draft_writer order by draft_id, added_at, staff_id',
      )
    ).rows,
  }));
}

export async function treeOf(w: PublishWorld, id: string): Promise<JsonObject> {
  const row = (await draftRows(w)).drafts.find((draft) => draft.id === id);
  if (row === undefined) throw new Error('no draft row');
  return JSON.parse(row.config as string) as JsonObject;
}

// The rows of the drive list and of the test sets, each as a text.
function moreRows(w: PublishWorld): Promise<Row[]> {
  return w.central(async (c) => [
    ...(await c.query<Row>('select t::text as row from public.drive_database t order by 1')).rows,
    ...(await c.query<Row>('select t::text as row from public.drive_config_test_set t order by 1'))
      .rows,
  ]);
}

export interface Before {
  snapshot: PublishSnapshot;
  more: Row[];
}

export async function stateOf(w: PublishWorld): Promise<Before> {
  return { snapshot: await w.snapshot(), more: await moreRows(w) };
}

// "No write" of the test-case file. A refusal also writes no audit event of another kind.
export async function nothingWritten(w: PublishWorld, before: Before): Promise<void> {
  expect(await stateOf(w)).toStrictEqual(before);
}

// Puts in a recorded version as the superuser: the committed files of a drive with an edit, with a
// configuration that `record` can refuse. testSet false: no test candidate file.
export async function putSource(
  w: PublishWorld,
  input: {
    code: string;
    version?: number;
    from?: string; // default kp_cons_2024
    edit?: (config: JsonObject) => void;
    testSet?: boolean;
  },
): Promise<void> {
  const { code, version = 1, from = CODE } = input;
  const files = editedVersionFiles({
    root: DEFAULT_DRIVES_ROOT,
    driveCode: from,
    version,
    edit: () => undefined,
  });
  const decode = (bytes: Uint8Array | null): string => new TextDecoder().decode(bytes ?? undefined);
  const config = JSON.parse(decode(files.config)) as JsonObject;
  config.driveCode = code;
  (config.rules as JsonObject).version = `${code}.v${String(version)}`;
  input.edit?.(config);
  await w.putVersion(code, version, config);
  if (input.testSet === false) return;
  const candidates = JSON.parse(decode(files.candidates)) as JsonObject;
  candidates.driveCode = code;
  const openPoints = files.openPoints === null ? null : decode(files.openPoints);
  await w.pg.guardOff(CENTRAL, (c) =>
    c.query(
      'insert into public.drive_config_test_set (drive_code, version, candidates, open_points) values ($1, $2, $3, $4)',
      [code, version, JSON.stringify(candidates), openPoints],
    ),
  );
}

// Runs fn with an app of the candidate group on the same PostgreSQL and Redis. `session` is the
// Cookie header text of a candidate session.
export async function withCandidateApp<T>(
  w: PublishWorld,
  fn: (server: Server, session: string) => Promise<T>,
  now: () => Date = () => w.now(),
): Promise<T> {
  const app = await createApp(
    loadApiConfig({
      ...notifyTestEnv(),
      ...accountTestEnv(),
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: w.pg.appUrl,
      REDIS_URL: w.ownRedis.url,
      LOG_LEVEL: 'error',
      TRUST_PROXY_HOPS: '1',
    }),
    { logStream: new LogCapture(), account: { now } },
  );
  try {
    await app.init();
    const { sessions } = app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
    const id = randomUUID();
    const made = await sessions.create(id, await sessions.generation(id));
    if (made === undefined) throw new Error('no candidate session');
    return await fn(app.getHttpServer(), `${SESSION_COOKIE}=${made.token}`);
  } finally {
    await app.close();
  }
}
