// R1-87: a submitted application keeps the area value of its profile snapshot after a change of
// the permanent address of the profile (the read, the PDF, the edit and a second submit).
import type { DraftView } from '@prb/application';
import { runApplicationPdf } from '@prb/documents/jobs';
import { K1, createFakeRenderer } from '@prb/documents/test-support';
import { createFileStore } from '@prb/files';
import { runPrintCopy } from '@prb/files/jobs';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import {
  ADDR_HILL,
  ADDR_PLAIN,
  EFR,
  areaCand,
  efrBody,
  efrDrive,
  fillEfr,
  moveAddress,
  seedAreaMasters,
} from './area-world.js';
import { E_MID, body, editToken, moveTo, save } from './edit-world.js';
import { fileRows, filesConfig } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  T1,
  applicationOf,
  driveEvents,
  readDraft,
  setClock,
  submit,
  useSubmitWorld,
  type Cand,
} from './submit-world.js';
import type { ApiApp } from './account-world.js';

const world = useSubmitWorld();

async function setup(edit?: (config: Record<string, unknown>) => void): Promise<ProfileWorld> {
  const w = world();
  setClock(w, T1);
  await seedAreaMasters(w);
  await efrDrive(w, edit);
  return w;
}

/** A submitted application of P-HILL with bengali false. */
async function submittedHill(w: ProfileWorld, c: ApiApp): Promise<Cand & { sent: unknown }> {
  const hill = await areaCand(w, c, ADDR_HILL);
  const { version } = await fillEfr(c, hill, false);
  const sent = await efrBody(c, hill.cookie, version);
  const res = await submit(c, hill.cookie, EFR, sent);
  expect(res.status, res.text).toBe(200);
  return { ...hill, sent };
}

function extraOf(row: Row | undefined): Record<string, unknown> {
  return row?.extra_fields as Record<string, unknown>;
}

function subdivisionOf(row: Row | undefined): unknown {
  const snapshot = row?.profile_snapshot as {
    address: { permanent: { subdivision: { code: string } | null } };
  };
  return snapshot.address.permanent.subdivision?.code;
}

/** The value text after the label in the HTML of the PDF. */
function valueAfter(html: string, label: string): string | undefined {
  const at = html.indexOf(label);
  if (at < 0) return undefined;
  return />\s*(Yes|No)\s*</.exec(html.slice(at + label.length))?.[1];
}

/** The print copies of the files of the account, then the application PDF; the HTML. */
async function pdfHtml(w: ProfileWorld, accountId: string): Promise<string> {
  const config = filesConfig();
  const store = createFileStore(config);
  const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
  try {
    for (const file of await fileRows(EFR, accountId)) {
      await runPrintCopy(
        { centralDatabaseUrl: w.pg.appUrl, store, logger: silent },
        { driveCode: EFR, fileId: String(file.id) },
        { jobId: `print-${String(file.id)}`, lastAttempt: true },
      );
    }
    const row = await applicationOf(w, EFR, accountId);
    const renderer = createFakeRenderer();
    const result = await runApplicationPdf(
      {
        centralDatabaseUrl: w.pg.appUrl,
        store,
        renderer,
        logger: silent,
        checksumKey: K1,
      },
      { driveCode: EFR, applicationId: String(row?.id) },
      { jobId: `pdf-${EFR}-1`, lastAttempt: true },
    );
    expect(result).toEqual({ status: 'made' });
    const html = renderer.calls[0];
    if (html === undefined) throw new Error('no render');
    return html;
  } finally {
    store.close();
  }
}

describe('R1-87 a submitted application keeps its area value', () => {
  it('TC-R1-87-60 a profile change after the submit changes nothing', async () => {
    const w = await setup();
    const c = await w.c();
    const hill = await submittedHill(w, c);
    const before = await applicationOf(w, EFR, hill.id);
    expect(subdivisionOf(before)).toBe('55');
    expect(extraOf(before).hill_area).toBe(true);
    const audit = await w.auditCounts();
    const moved = await moveAddress(w, hill, ADDR_PLAIN);
    expect(moved.status, moved.text).toBe(200);
    const events = await w.auditEvents('profile.address_update');
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(await w.auditCounts()).not.toStrictEqual(audit);
    const res = await readDraft(c, hill.cookie, EFR);
    expect(res.status, res.text).toBe(200);
    const view = res.body as DraftView;
    expect(view.values.hill_area).toBe(true);
    expect(view.profile.address?.permanent.subdivision?.code).toBe('55');
    const html = await pdfHtml(w, hill.id);
    expect(valueAfter(html, 'Permanent address in a hill area')).toBe('Yes');
    expect(html).not.toContain('Khoribari');
    const after = await applicationOf(w, EFR, hill.id);
    const skip = ['summary_version', 'changed_at'];
    const rest = (row: Row | undefined): Record<string, unknown> =>
      Object.fromEntries(Object.entries(row ?? {}).filter(([key]) => !skip.includes(key)));
    expect(rest(after)).toStrictEqual(rest(before));
  });

  it('TC-R1-87-61 an edit after a profile change keeps the area value', async () => {
    const w = await setup((config) => {
      const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
      rules.form.fields.push({
        id: 'nickname',
        section: 'personal',
        type: 'text',
        maxLength: 40,
        required: false,
        label: { en: 'Nickname', bn: 'ডাকনাম' },
      });
      config.editWindow = {
        opensAt: '2024-04-08T00:00:00+05:30',
        closesAt: '2024-04-14T23:59:59+05:30',
        maxEdits: 1,
        fields: ['nickname'],
      };
    });
    const c = await w.c();
    const hill = await submittedHill(w, c);
    expect((await moveAddress(w, hill, ADDR_PLAIN)).status).toBe(200);
    await moveTo(w, c, hill, E_MID);
    const token = await editToken(w, c, hill, EFR);
    const res = await save(c, hill.cookie, EFR, body(token, { nickname: 'Tenzing' }));
    expect(res.status, res.text).toBe(200);
    const [edited] = await driveEvents(w, EFR, 'application.edited');
    // The old value of nickname is empty, so old_value has no key; it has no other key either.
    const oldKeys = Object.keys(edited?.old_value as object);
    expect(oldKeys.filter((key) => key !== 'nickname')).toStrictEqual([]);
    const changed = { ...(edited?.new_value as Record<string, unknown>) };
    delete changed.editNo;
    delete changed.version;
    expect(changed).toStrictEqual({ nickname: 'Tenzing' });
    expect(extraOf(await applicationOf(w, EFR, hill.id)).hill_area).toBe(true);
  });

  it('TC-R1-87-62 a second submit after a profile change gives the submitted view', async () => {
    const w = await setup();
    const c = await w.c();
    const hill = await submittedHill(w, c);
    expect((await moveAddress(w, hill, ADDR_PLAIN)).status).toBe(200);
    const res = await submit(c, hill.cookie, EFR, hill.sent);
    expect(res.status, res.text).toBe(200);
    expect((res.body as DraftView).values.hill_area).toBe(true);
    expect(await driveEvents(w, EFR, 'application.submitted')).toHaveLength(1);
    const read = await readDraft(c, hill.cookie, EFR);
    expect((read.body as DraftView).values.hill_area).toBe(true);
  });
});
