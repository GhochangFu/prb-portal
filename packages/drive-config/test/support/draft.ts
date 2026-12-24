// Draft texts for the unit tests of `src/draft` (R1-108). The sources are the committed drive files;
// each other drive is made in memory.
import { join } from 'node:path';
import { canonicalText } from '@prb/drives';
import type { Json } from '@prb/drives';
import { applyBasicChange, startTexts } from '../../src/draft/tree.js';
import type { BasicChange, DraftBasic } from '../../src/draft/types.js';
import { readDriveFiles } from '../../src/files.js';
import { REPO_DRIVES_ROOT } from './trees.js';
import type { JsonObject } from './trees.js';

export interface SourceTexts {
  content: string;
  candidates: string;
  openPoints: string | null;
}

/** The texts of a committed version as the tables hold them, after an optional edit. */
export async function sourceOf(
  code: string,
  edit?: (config: JsonObject) => void,
): Promise<SourceTexts> {
  const read = await readDriveFiles(join(REPO_DRIVES_ROOT, code, 'v1.json'), REPO_DRIVES_ROOT);
  if (!read.ok || read.files.candidates === null) {
    throw new Error(`no files of ${code}`);
  }
  const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
  const config = objectOf(decode(read.files.config));
  edit?.(config);
  return {
    content: canonicalText(config as Json),
    candidates: decode(read.files.candidates),
    openPoints: read.files.openPoints === null ? null : decode(read.files.openPoints),
  };
}

export function objectOf(text: string): JsonObject {
  return JSON.parse(text) as JsonObject;
}

/** The start text of the configuration of a draft with the version 1. */
export function startOf(source: SourceTexts, driveCode: string): string {
  return startTexts(source, { driveCode, version: 1 }).config;
}

/** The text after a change that must be accepted. */
export function changed(config: string, change: BasicChange, source: SourceTexts): string {
  const result = applyBasicChange(config, change, source.content);
  if (!result.ok) {
    throw new Error(result.code);
  }
  return result.config;
}

type PostsChange = Extract<BasicChange, { part: 'posts' }>;
type FeesChange = Extract<BasicChange, { part: 'fees' }>;
export type PostInput = PostsChange['posts'][number];

/** A posts row with made-up names. */
export function post(from: number | null, code: string, total: number | null = 1): PostInput {
  return { from, code, nameEn: `Post ${code}`, nameBn: 'পদ', total };
}

export function posts(...rows: PostInput[]): PostsChange {
  return { part: 'posts', posts: rows };
}

/** The fee change with the present values of a draft, and with an edit of the change. */
export function feesOf(basic: DraftBasic, edit?: (change: FeesChange) => void): FeesChange {
  const change: FeesChange = {
    part: 'fees',
    esahaj: { enabled: basic.esahaj.enabled, chargePaise: basic.esahaj.chargePaise ?? -1 },
    rows: basic.feeRows.map((row) => ({
      id: row.id,
      applicationFee: row.applicationFee ?? -1,
      processingCharge: row.processingCharge ?? -1,
    })),
  };
  edit?.(change);
  return change;
}

/** The fee change that sets the application fee of `fee_full`. */
export function fullFee(basic: DraftBasic, paise: number): FeesChange {
  return feesOf(basic, (change) => {
    for (const row of change.rows) {
      if (row.id === 'fee_full') {
        row.applicationFee = paise;
      }
    }
  });
}
