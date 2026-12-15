// R1-60 (lead decision L3): the draft view has 3 new parts. `declarations` are the stored upload
// declarations of the draft; `documents` are all documents of the drive with `needed` and the
// condition of the drive file; `applicantName` is the name of the account (planner decision P5).
// `files` stays as R1-15. A save of a section and a confirm of a file keep the declarations.
import { F1 } from '@prb/files/test-support';
import { MIGRATOR, driveDb, withLogin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  P1,
  P7,
  SVC_N,
  T1,
  draftRow,
  fileDrive,
  readDraft,
  saveSection,
  setClock,
  up,
  useFilesWorld,
  withDraft,
} from './files-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';
const DOCS = 't_docs_2024';
const STORED = {
  textKey: 'upload.declaration.photo',
  textVersion: 1,
  lang: 'bn',
  tickedAt: '2024-03-10T06:30:00.000Z',
};
const DOC_LIMITS = {
  contentTypes: ['application/pdf'],
  minBytes: 102400,
  maxBytes: 307200,
  widthPx: null,
  heightPx: null,
};

// Sets the declarations of the draft of an account with a direct SQL update as prb_migrator (the
// route of a declaration comes in Task 3).
async function storeDeclarations(
  w: ProfileWorld,
  code: string,
  accountId: string,
  declarations: Record<string, unknown>,
): Promise<void> {
  await withLogin(w.pg, MIGRATOR, driveDb(code), async (c) => {
    const result = await c.query(
      'update application_draft set declarations = $2::jsonb where candidate_id = $1',
      [accountId, JSON.stringify(declarations)],
    );
    expect(result.rowCount).toBe(1);
  });
}

function bodyOf(res: request.Response): Record<string, unknown> {
  expect(res.status, res.text).toBe(200);
  return res.body as Record<string, unknown>;
}

describe('R1-60 the new parts of the draft view', () => {
  it('TC-R1-60-51 the draft view has declarations, documents and applicantName', async () => {
    const w = world();
    await fileDrive(w, DOCS);
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, DOCS);
    expect((await saveSection(c, p1.cookie, DOCS, 'service', 1, SVC_N)).status).toBe(200);
    await storeDeclarations(w, DOCS, p1.id, { photo: STORED });

    const body = bodyOf(await readDraft(c, p1.cookie, DOCS));
    expect(body.declarations).toStrictEqual({ photo: STORED });
    expect(body.applicantName).toBe('ANANYA MONDAL');
    expect(body.documents).toStrictEqual([
      {
        slot: 'document.madhyamik_admit',
        label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
        needed: true,
        requiredIf: null,
        limits: DOC_LIMITS,
      },
      {
        slot: 'document.caste_cert',
        label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
        needed: false,
        requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
        limits: DOC_LIMITS,
      },
      {
        slot: 'document.msp_cert',
        label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
        needed: false,
        requiredIf: { op: 'is_true', field: 'msp' },
        limits: DOC_LIMITS,
      },
      {
        slot: 'document.exsm_cert',
        label: {
          en: 'Ex-serviceman discharge certificate',
          bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র',
        },
        needed: false,
        requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
        limits: {
          contentTypes: ['application/pdf', 'image/jpeg'],
          minBytes: 51200,
          maxBytes: 512000,
          widthPx: null,
          heightPx: null,
        },
      },
    ]);
    const files = body.files as { slot: string }[];
    expect(files.map((file) => file.slot)).toEqual([
      'photo',
      'signature',
      'document.madhyamik_admit',
    ]);
    expect(JSON.stringify(body)).not.toMatch(/files\/|X-Amz-|objectKey/);

    // A draft in a drive with no document.
    const p7 = await withDraft(w, c, P7, DBW);
    const other = bodyOf(await readDraft(c, p7.cookie, DBW));
    expect(other.documents).toStrictEqual([]);
    expect(other.declarations).toStrictEqual({});
    expect(other.applicantName).toBe('ANANYA MONDAL');
  });

  it('TC-R1-60-45 (d) a save of a section and a confirm of a file keep the declarations', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, DBW);
    await storeDeclarations(w, DBW, p1.id, { photo: STORED });

    const saved = bodyOf(await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N));
    expect(saved.declarations).toStrictEqual({ photo: STORED });
    expect((await draftRow(w, DBW, p1.id))?.declarations).toStrictEqual({ photo: STORED });

    const confirmed = bodyOf(await up(c, p1.cookie, DBW, 'photo', F1));
    expect(confirmed.declarations).toStrictEqual({ photo: STORED });
    const row = await draftRow(w, DBW, p1.id);
    expect(row?.declarations).toStrictEqual({ photo: STORED });
    expect(row?.version).toBe(3);
  });
});
