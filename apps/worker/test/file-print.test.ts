// The print copy job and its sweep (R1-15, Task 11), run through Redis, the worker, PostgreSQL and
// a real S3 store. The encoder is tested in packages/files; these tests check the job: the row,
// the object, the audit rows and the log lines.
import { sniffType } from '@prb/files/pure';
import { J, JC, JI, JX, sha } from '@prb/files/test-support';
import { describe, expect, it } from 'vitest';
import { useFilePrintWorld, DRIVE } from './file-print-world.js';

const world = useFilePrintWorld();

// The markers of the segments before the scan, with the bytes of each segment.
function segments(bytes: Uint8Array): { marker: number; body: Uint8Array }[] {
  const found: { marker: number; body: Uint8Array }[] = [];
  let pos = 2;
  while (pos + 3 < bytes.length && bytes[pos] === 0xff) {
    const marker = bytes[pos + 1] ?? 0;
    const length = ((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0);
    found.push({ marker, body: bytes.subarray(pos + 4, pos + 2 + length) });
    if (marker === 0xda) break;
    pos += 2 + length;
  }
  return found;
}

// A baseline JPEG with 3 components, the size and no EXIF, no ICC profile, no comment.
function expectPlain(bytes: Uint8Array, widthPx: number, heightPx: number): void {
  expect(sniffType(bytes)).toBe('image/jpeg');
  const found = segments(bytes);
  const markers = found.map((s) => s.marker);
  expect(markers).toContain(0xc0);
  expect(markers).not.toContain(0xc2);
  expect(markers).not.toContain(0xe1);
  expect(markers).not.toContain(0xe2);
  expect(markers).not.toContain(0xfe);
  const sof = found.find((s) => s.marker === 0xc0)?.body;
  expect(sof?.[5]).toBe(3);
  expect(((sof?.[1] ?? 0) << 8) | (sof?.[2] ?? 0)).toBe(heightPx);
  expect(((sof?.[3] ?? 0) << 8) | (sof?.[4] ?? 0)).toBe(widthPx);
  const all = Buffer.from(bytes).toString('latin1');
  expect(all).not.toContain('TC-CAM');
  expect(all).not.toContain('Exif');
  expect(all).not.toContain('ICC_PROFILE');
}

async function madeCopy(w: ReturnType<typeof world>, id: string): Promise<Uint8Array> {
  const row = await w.fileRow(id);
  expect(row.print_state).toBe('made');
  const bytes = await w.objectAt(row.print_key ?? '');
  if (bytes === undefined) throw new Error('no print object');
  return bytes;
}

describe('the job print-copy', () => {
  it('TC-R1-15-45 makes the print copy of a photo', async () => {
    const w = world();
    const file = await w.checkedFile('photo', J(138, 177, 51200));
    const jobId = await w.addPrintJob(file.id);
    expect((await w.waitForJob(w.printQueue, jobId)).state).toBe('completed');
    const row = await w.fileRow(file.id);
    expect(row.print_key).toMatch(/^print\/drive_a\/[a-z2-7]{26}$/);
    expect(row.print_key).not.toBe(row.object_key);
    const bytes = await madeCopy(w, file.id);
    expectPlain(bytes, 138, 177);
    expect(bytes.length).toBeLessThanOrEqual(25600);
    expect(row.print_size_bytes).toBe(bytes.length);
    expect(row.print_sha256).toBe(sha(bytes));
    const events = await w.events();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'application.file_print_copy_made',
      actor_id: 'file-print',
      actor_role: 'system',
      ip: null,
      object_type: 'application_file',
      object_id: file.candidateId,
      request_id: jobId,
    });
    expect(events[0]?.new_value).toEqual({ slot: 'photo', sizeBytes: bytes.length, quality: 85 });
    const made = w.lines().filter((l) => l.event === 'print_copy_made');
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ driveCode: DRIVE, slot: 'photo', fileId: file.id, jobId });
    expect(JSON.stringify(made[0])).not.toContain('print/');
  });

  it('TC-R1-15-46 makes the print copy of a signature', async () => {
    const w = world();
    // The print copy has a fixed size: also a source of another size gives 350 x 90.
    for (const source of [J(350, 90, 30720), J(700, 180, 60000)]) {
      const file = await w.checkedFile('signature', source);
      const jobId = await w.addPrintJob(file.id);
      expect((await w.waitForJob(w.printQueue, jobId)).state).toBe('completed');
      const bytes = await madeCopy(w, file.id);
      expectPlain(bytes, 350, 90);
      expect(bytes.length).toBeLessThanOrEqual(10240);
    }
  });

  it('TC-R1-15-48 the same job again changes nothing', async () => {
    const w = world();
    const file = await w.checkedFile('photo', J(138, 177, 51200));
    const first = await w.addPrintJob(file.id);
    await w.waitForJob(w.printQueue, first);
    const before = await w.fileRow(file.id);
    const objects = await w.printObjectCount();
    expect(objects).toBeGreaterThan(0);
    const second = await w.addPrintJob(file.id);
    expect((await w.waitForJob(w.printQueue, second)).state).toBe('completed');
    expect(await w.fileRow(file.id)).toEqual(before);
    // No new print object.
    expect(await w.printObjectCount()).toBe(objects);
    expect(await w.events()).toHaveLength(1);
    const exists = w.lines().filter((l) => l.event === 'print_copy_exists');
    expect(exists).toHaveLength(1);
    expect(exists[0]).toMatchObject({ fileId: file.id, jobId: second });
  });

  it('TC-R1-15-49 a replaced file gets no print copy', async () => {
    const w = world();
    const u1 = await w.checkedFile('photo', J(138, 177, 51200, 1), { candidateId: 'cand-r' });
    await w.setState(u1.id, 'replaced');
    const u2 = await w.checkedFile('photo', J(138, 177, 51200, 2), { candidateId: 'cand-r' });
    const first = await w.addPrintJob(u1.id);
    expect((await w.waitForJob(w.printQueue, first)).state).toBe('completed');
    const row = await w.fileRow(u1.id);
    expect(row.print_state).toBe('skipped');
    expect(row.print_key).toBeNull();
    const skipped = w.lines().filter((l) => l.event === 'print_copy_skipped');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ reason: 'replaced', fileId: u1.id });
    const events = await w.events();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'application.file_print_copy_skipped',
      object_id: 'cand-r',
      new_value: { reason: 'replaced' },
    });
    const second = await w.addPrintJob(u2.id);
    expect((await w.waitForJob(w.printQueue, second)).state).toBe('completed');
    expect((await w.fileRow(u2.id)).print_state).toBe('made');
  });

  it('TC-R1-15-50 other bytes at the key fail the job at once, with 1 attempt (owner fix 2e)', async () => {
    const w = world();
    const file = await w.checkedFile('photo', J(138, 177, 51200));
    await w.rootPut(file.key, J(138, 177, 40000, 9));
    const jobId = await w.addPrintJob(file.id);
    const done = await w.waitForJob(w.printQueue, jobId);
    expect(done).toEqual({ state: 'failed', attemptsMade: 1 });
    const row = await w.fileRow(file.id);
    expect(row.print_state).toBe('failed');
    expect(row.print_key).toBeNull();
    const events = await w.events();
    expect(events).toHaveLength(1);
    expect(events[0]?.action).toBe('application.file_print_copy_failed');
    expect(events[0]?.new_value).toEqual({ code: 'checksum_mismatch' });
    const failed = w.lines().filter((l) => l.event === 'print_copy_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ code: 'checksum_mismatch', fileId: file.id });
    // The worker writes the line of a failed attempt after the job state is in Redis: wait for it.
    const attempts = () => w.lines().filter((l) => l.event === 'file_print_job_failed');
    await w.until(() => attempts().length >= 1);
    expect(attempts()).toHaveLength(1);
    expect(attempts()[0]).toMatchObject({ errorCode: 'checksum_mismatch' });
    expect(JSON.stringify(attempts()[0])).not.toContain(file.key);
  });

  it('TC-R1-15-52 an EXIF, a CMYK and a P3 photo give a plain copy', async () => {
    const w = world();
    for (const source of [
      JX(138, 177, 40000),
      JC(138, 177, 40000),
      JI(138, 177, 40000),
      JX(276, 354, 90000),
    ]) {
      const file = await w.checkedFile('photo', source);
      const jobId = await w.addPrintJob(file.id);
      expect((await w.waitForJob(w.printQueue, jobId)).state).toBe('completed');
      const bytes = await madeCopy(w, file.id);
      expectPlain(bytes, 138, 177);
      expect(bytes.length).toBeLessThanOrEqual(25600);
    }
  });

  it('TC-R1-15-53 the job waits for a storage that does not answer', async () => {
    const w = world();
    const file = await w.checkedFile('photo', J(138, 177, 51200));
    await w.store.stopServer();
    const jobId = await w.addPrintJob(file.id, { backoff: { type: 'fixed', delay: 1000 } });
    const failures = () => w.lines().filter((l) => l.event === 'file_print_job_failed');
    await w.until(() => failures().length >= 2);
    // The queue waits, so attempt 3 cannot start before the store answers.
    await w.printQueue.pause();
    await w.store.startServer();
    // The S3 port answers before the store can read an object: wait for a real read, not a time.
    await w.until(async () => (await w.objectAt(file.key).catch(() => undefined)) !== undefined);
    await w.printQueue.resume();
    const done = await w.waitForJob(w.printQueue, jobId);
    expect(done).toEqual({ state: 'completed', attemptsMade: 3 });
    expect(failures()).toHaveLength(2);
    for (const line of failures()) {
      expect(line).toMatchObject({ errorName: 'PrintJobError', errorCode: 'storage_unavailable' });
      expect(JSON.stringify(line)).not.toContain(w.store.endpoint);
    }
    expect((await w.fileRow(file.id)).print_state).toBe('made');
  });

  it('no log line and no span has a key or a checksum', async () => {
    const w = world();
    const photo = await w.checkedFile('photo', J(138, 177, 51200));
    const bad = await w.checkedFile('signature', J(350, 90, 30720));
    await w.rootPut(bad.key, J(350, 90, 20000, 3));
    const ids = [await w.addPrintJob(photo.id), await w.addPrintJob(bad.id)];
    for (const id of ids) await w.waitForJob(w.printQueue, id);
    await w.until(() => w.memory.spans.length > 0);
    expect(w.lines().length).toBeGreaterThan(0);
    await w.expectNoFileSecret();
  });
});

describe('the sweep file-print-sweep', () => {
  it('TC-R1-15-51 (sweep) the sweep queues each checked photo and signature with print_state none', async () => {
    const w = world();
    const photo = await w.checkedFile('photo', J(138, 177, 51200));
    const signature = await w.checkedFile('signature', J(350, 90, 30720));
    await w.checkedFile('document.msp_cert', J(138, 177, 51200));
    await w.checkedFile('photo', J(138, 177, 51200), { printState: 'made' });
    await w.printQueue.pause();
    const count = async () =>
      (
        await w.printQueue.getJobs(
          ['waiting', 'prioritized', 'delayed', 'active', 'completed', 'failed'],
          0,
          -1,
        )
      ).length;
    const first = await w.addSweepJob();
    expect((await w.waitForJob(w.sweepQueue, first)).state).toBe('completed');
    expect(await count()).toBe(2);
    const second = await w.addSweepJob();
    expect((await w.waitForJob(w.sweepQueue, second)).state).toBe('completed');
    expect(await count()).toBe(2);
    const job = await w.printQueue.getJob(`print-${DRIVE}-${photo.id}`);
    expect(job?.name).toBe('print-copy');
    expect(job?.data).toEqual({ driveCode: DRIVE, fileId: photo.id });
    expect(job?.opts.attempts).toBe(5);
    await w.printQueue.resume();
    await w.until(async () => {
      const rows = await Promise.all([w.fileRow(photo.id), w.fileRow(signature.id)]);
      return rows.every((r) => r.print_state === 'made');
    });
  });

  it('gate A2: the sweep retries a job of a none row that is in the failed set', async () => {
    const w = world();
    const file = await w.checkedFile('photo', J(138, 177, 51200));
    const jobId = `print-${DRIVE}-${file.id}`;
    // The drive is not ready for the only attempt: the job fails and the row stays none.
    await w.setDriveState('creating');
    try {
      await w.addPrintJob(file.id, { jobId, attempts: 1 });
      expect((await w.waitForJob(w.printQueue, jobId)).state).toBe('failed');
    } finally {
      await w.setDriveState('ready');
    }
    expect((await w.fileRow(file.id)).print_state).toBe('none');
    const sweep = await w.addSweepJob();
    expect((await w.waitForJob(w.sweepQueue, sweep)).state).toBe('completed');
    // The sweep moved the job out of the failed set before it ended.
    expect(await (await w.printQueue.getJob(jobId))?.getState()).not.toBe('failed');
    await w.until(async () => (await w.fileRow(file.id)).print_state === 'made');
    expect((await w.waitForJob(w.printQueue, jobId)).state).toBe('completed');
    const runs = w.lines().filter((l) => l.event === 'print_sweep_run');
    expect(runs.map((l) => l.queued)).toEqual([1]);
    // The job of the row is completed: a second run adds nothing and counts nothing.
    const again = await w.addSweepJob();
    expect((await w.waitForJob(w.sweepQueue, again)).state).toBe('completed');
    expect(
      w
        .lines()
        .filter((l) => l.event === 'print_sweep_run')
        .map((l) => l.queued),
    ).toEqual([1, 0]);
  });

  it('gate A2: the sweep does not count a job that the queue has already', async () => {
    const w = world();
    const file = await w.checkedFile('photo', J(138, 177, 51200));
    await w.printQueue.pause();
    const jobId = await w.addPrintJob(file.id, { jobId: `print-${DRIVE}-${file.id}` });
    const sweep = await w.addSweepJob();
    expect((await w.waitForJob(w.sweepQueue, sweep)).state).toBe('completed');
    expect(
      w
        .lines()
        .filter((l) => l.event === 'print_sweep_run')
        .map((l) => l.queued),
    ).toEqual([0]);
    await w.printQueue.resume();
    expect((await w.waitForJob(w.printQueue, jobId)).state).toBe('completed');
  });
});
