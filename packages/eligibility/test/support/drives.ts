import { readFileSync } from 'node:fs';
import { loadDriveConfig, loadDriveConfigText } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';

/** The folder `drives/` of the repository. */
const DRIVES_ROOT = new URL('../../../../drives/', import.meta.url);

/** The 4 drives of the repository. */
export const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;

/** A loaded drive configuration. */
export interface LoadedDrive {
  facts: DriveFacts;
  rules: RuleConfig;
}

/** A JSON object of a test copy. */
export interface JsonObject {
  [key: string]: unknown;
}

function fileText(code: string): string {
  return readFileSync(new URL(`${code}/v1.json`, DRIVES_ROOT), 'utf8');
}

function ok(result: ReturnType<typeof loadDriveConfigText>): LoadedDrive {
  if (!result.ok) {
    throw new Error(`the drive does not load: ${JSON.stringify(result.errors)}`);
  }
  return { facts: result.facts, rules: result.rules };
}

/** The drive `drives/<code>/v1.json` of the repository, loaded. */
export function repoDrive(code: string): LoadedDrive {
  const bytes = new Uint8Array(readFileSync(new URL(`${code}/v1.json`, DRIVES_ROOT)));
  return ok(loadDriveConfig(bytes, `drives/${code}/v1.json`));
}

/** A changed copy of a drive of the repository, loaded. */
export function editedDrive(code: string, edit: (config: JsonObject) => void): LoadedDrive {
  const config = JSON.parse(fileText(code)) as JsonObject;
  edit(config);
  return ok(loadDriveConfigText(JSON.stringify(config)));
}

/** The `rules` object of a JSON copy. */
export function rulesOf(config: JsonObject): JsonObject {
  return config.rules as JsonObject;
}

/** The field with the ID of a JSON copy. */
export function fieldOf(config: JsonObject, id: string): JsonObject {
  const form = rulesOf(config).form as { fields: JsonObject[] };
  const field = form.fields.find((entry) => entry.id === id);
  if (field === undefined) {
    throw new Error(`no field ${id}`);
  }
  return field;
}

/** Gives a copy a new drive code (and the rule version that goes with it). */
export function renamed(config: JsonObject, code: string): void {
  config.driveCode = code;
  rulesOf(config).version = `${code}.v1`;
}

/** Takes the code out of the values of each condition on the field (a leaf `in` or `not_in`). */
function dropValue(node: unknown, field: string, code: string): void {
  if (Array.isArray(node)) {
    node.forEach((part) => {
      dropValue(part, field, code);
    });
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const entry = node as { field?: unknown; values?: unknown };
  if (entry.field === field && Array.isArray(entry.values)) {
    entry.values = (entry.values as unknown[]).filter((value) => value !== code);
  }
  Object.values(node).forEach((value) => {
    dropValue(value, field, code);
  });
}

/** A past drive shape: the option code leaves the pick-list and each condition on the field. */
export function withoutOption(config: JsonObject, field: string, code: string): void {
  const pickList = fieldOf(config, field) as { options: { code: string }[] };
  pickList.options = pickList.options.filter((option) => option.code !== code);
  const rules = rulesOf(config);
  dropValue([rules.eligibility, rules.age, rules.fee, rules.documents], field, code);
}
