// The 3 files of a recorded version for git (R1-108, owner answer Q3 (a)): the names, the format,
// the check of the command with the files, and the versions that have no such file.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadDriveConfigText } from '@prb/drives';
import { check, format, resolveConfig } from 'prettier';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runDriveConfigCli } from '../src/index.js';
import { readVersionFile } from '../src/publish-entry.js';
import type { VersionFileName } from '../src/publish-entry.js';
import { recordIo } from './support/cli.js';
import { NEW_CODE, hashOf, names, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';
import { sentDraft, testRecorder } from './support/recorder.js';
import { CODE, REPO_DRIVES_ROOT } from './support/trees.js';

const NAMES: readonly VersionFileName[] = ['config', 'candidates', 'open-points'];

let w: DraftWorld;

beforeAll(async () => {
  w = await startDraftWorld();
}, 600_000);

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.clean();
});

// `ignoreBOM: true` keeps a byte order mark in the text, so the test can see it.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

async function fileOf(driveCode: string, version: number, name: VersionFileName) {
  const file = await readVersionFile(w.first, { driveCode, version, name });
  if (file === undefined) {
    throw new Error(`no file ${name}`);
  }
  return { fileName: file.fileName, text: decoder.decode(file.bytes) };
}

/** Version 1 of a new drive from a sent draft, recorded by the recorder. Gives the draft ID. */
async function recordedDraft(): Promise<string> {
  await w.setDrive(NEW_CODE, 'ready');
  const { draft, requestId } = await sentDraft(w, (started) =>
    w.saved(started, names('KP Constable 2027')),
  );
  const recorder = await testRecorder(w);
  try {
    expect(await recorder.runOnce()).toStrictEqual({
      kind: 'done',
      requestId,
      state: 'recorded',
      code: null,
    });
  } finally {
    await recorder.close();
  }
  return draft.id;
}

/** The result of `drive-config check` for version 1 of the new drive in the tree. */
async function checkTree(root: string): Promise<{ status: string; contentHash: string }> {
  const io = recordIo();
  const file = join(root, NEW_CODE, 'v1.json');
  const exit = await runDriveConfigCli(['check', file, '--root', root], {}, io.io);
  expect(io.err).toEqual([]);
  expect(exit).toBe(0);
  return JSON.parse(io.stdout()) as { status: string; contentHash: string };
}

describe('the files of a recorded version', () => {
  it('TC-R1-108-85 the 3 files pass the check of the command with the recorded hash', async () => {
    const id = await recordedDraft();
    const { draft, candidates, openPoints } = await w.filesOf(id);
    const [config, candidateFile, points] = await Promise.all(
      NAMES.map((name) => fileOf(NEW_CODE, 1, name)),
    );
    if (config === undefined || candidateFile === undefined || points === undefined) {
      throw new Error('no file');
    }
    expect([config.fileName, candidateFile.fileName, points.fileName]).toEqual([
      'v1.json',
      'v1.candidates.json',
      'open-points.json',
    ]);
    // The candidates are the stored text, so each note is there.
    expect(candidateFile.text).toBe(candidates);
    const { candidates: list } = JSON.parse(candidateFile.text) as {
      candidates: { note?: string }[];
    };
    expect(list.filter((item) => (item.note ?? '') !== '').length).toBeGreaterThan(100);
    expect(JSON.parse(points.text)).toStrictEqual(JSON.parse(openPoints ?? ''));

    const root = await mkdtemp(join(tmpdir(), 'prb-version-files-'));
    try {
      await mkdir(join(root, NEW_CODE));
      const paths = [
        join(root, NEW_CODE, config.fileName),
        join(root, NEW_CODE, candidateFile.fileName),
        join(root, points.fileName),
      ] as const;
      await writeFile(paths[0], config.text);
      await writeFile(paths[1], candidateFile.text);
      await writeFile(paths[2], points.text);
      const recorded = { status: 'passed', contentHash: hashOf(draft.config) };
      expect(await checkTree(root)).toMatchObject(recorded);

      // The format command of the repository changes no content (R23).
      const options = await resolveConfig(join(REPO_DRIVES_ROOT, 'open-points.json'));
      expect(options).toMatchObject({ printWidth: 100 });
      for (const [path, text] of [
        [paths[0], config.text],
        [paths[2], points.text],
      ] as const) {
        const own = { ...options, filepath: path };
        const formatted = (await check(text, own)) ? text : await format(text, own);
        expect(await check(formatted, own)).toBe(true);
        expect(JSON.parse(formatted)).toStrictEqual(JSON.parse(text));
        await writeFile(path, formatted);
      }
      expect(await checkTree(root)).toMatchObject(recorded);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('TC-R1-108-87 (store) the configuration is UTF-8 with no byte order mark and 2 spaces', async () => {
    const { text } = await fileOf(CODE, 1, 'config');
    expect(text.startsWith('{\n  "')).toBe(true);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).not.toMatch(/\\u[0-9a-f]{4}/i);
    const loaded = loadDriveConfigText(text);
    const recorded = loadDriveConfigText(w.r.content);
    if (!loaded.ok || !recorded.ok) {
      throw new Error('not loaded');
    }
    expect(loaded.contentHash).toBe(hashOf(w.r.content));
    expect(loaded.facts.names.bn).toMatch(/[\u0980-\u09ff]/);
    expect(text).toContain(recorded.facts.names.bn);
  });

  it('TC-R1-108-85 (no file) a version with no such file gives nothing', async () => {
    const none = (driveCode: string, version: number, name: VersionFileName) =>
      expect(readVersionFile(w.first, { driveCode, version, name })).resolves.toBeUndefined();
    for (const name of NAMES) {
      await none(CODE, 2, name);
      await none(NEW_CODE, 1, name);
      await none('KP;1', 1, name);
      await none(CODE, 0, name);
      await none(CODE, 1_000_000, name);
    }
    // A version with no test set, then a test set with no open points.
    await w.setDrive(NEW_CODE, 'ready');
    await w.addVersion(NEW_CODE, 1);
    expect((await fileOf(NEW_CODE, 1, 'config')).fileName).toBe('v1.json');
    await none(NEW_CODE, 1, 'candidates');
    await none(NEW_CODE, 1, 'open-points');
    await w.forced((client) =>
      client.query(
        'insert into drive_config_test_set (drive_code, version, candidates, open_points) values ($1, 1, $2, null)',
        [NEW_CODE, w.r.candidates],
      ),
    );
    expect((await fileOf(NEW_CODE, 1, 'candidates')).text).toBe(w.r.candidates);
    await none(NEW_CODE, 1, 'open-points');
  });
});
