import type { RuleError } from '@prb/rules';
import { ErrorList, childPath, failure } from './errors.js';
import { isIsoDate } from './datetime.js';
import { checkFormatVersion, checkKeys, isObject, required } from './facts.js';
import type { JsonObject } from './facts.js';
import { checkText, readJsonObject } from './json-file.js';
import type { Json } from './json.js';
import { DRIVE_CODE_PATTERN, DRIVE_LIMITS } from './limits.js';
import { checkNfc } from './loader.js';

/** The answer of the owner to an open point: the day of the decision and its text. */
export interface OpenPointDecision {
  date: string;
  text: string;
}

/**
 * A question for the owner (design §8.3): a legacy rule that the files do not copy as it is. A
 * point without `decision` is still open.
 */
export interface OpenPoint {
  id: string;
  source: string;
  drives: string[];
  current: string;
  question: string;
  options: string[];
  recommendation: string;
  decision?: OpenPointDecision;
}

export type OpenPointsResult =
  { ok: true; points: OpenPoint[] } | { ok: false; errors: RuleError[] };

const ROOT_KEYS = ['formatVersion', 'points'];
const POINT_KEYS = [
  'id',
  'source',
  'drives',
  'current',
  'question',
  'options',
  'recommendation',
  'decision',
];
const DECISION_KEYS = ['date', 'text'];
const TEXT_KEYS = ['source', 'current', 'question', 'recommendation'] as const;
const POINT_ID = /^O[1-9][0-9]{0,2}$/;

/** Checks a list of texts with a size from `min` to `max`. */
function checkTextList(
  value: Json,
  path: string,
  errors: ErrorList,
  size: { min: number; max: number },
  checkEntry: (entry: Json, at: string) => boolean,
): value is string[] {
  if (!Array.isArray(value) || value.length < size.min || value.length > size.max) {
    errors.add(path, 'invalid_value');
    return false;
  }
  let ok = true;
  value.forEach((entry, index) => {
    ok = checkEntry(entry, `${path}[${String(index)}]`) && ok;
  });
  return ok;
}

/** Checks the optional decision of a point: an ISO date and a text. */
function checkDecision(point: JsonObject, path: string, errors: ErrorList): void {
  if (!('decision' in point)) {
    return;
  }
  const decision = point.decision;
  const at = childPath(path, 'decision');
  if (!isObject(decision)) {
    errors.add(at, 'invalid_value');
    return;
  }
  checkKeys(decision, DECISION_KEYS, at, errors);
  const date = required(decision, 'date', at, errors);
  if (date !== undefined && (typeof date !== 'string' || !isIsoDate(date))) {
    errors.add(childPath(at, 'date'), 'invalid_date');
  }
  const text = required(decision, 'text', at, errors);
  if (text !== undefined) {
    checkText(text, childPath(at, 'text'), errors, DRIVE_LIMITS.longText);
  }
}

function checkPoint(point: JsonObject, path: string, seen: Set<string>, errors: ErrorList): void {
  checkKeys(point, POINT_KEYS, path, errors);
  const id = required(point, 'id', path, errors);
  const idPath = childPath(path, 'id');
  if (id !== undefined) {
    if (typeof id !== 'string' || !POINT_ID.test(id)) {
      errors.add(idPath, 'invalid_value');
    } else if (seen.has(id)) {
      errors.add(idPath, 'duplicate_id');
    } else {
      seen.add(id);
    }
  }
  for (const key of TEXT_KEYS) {
    const value = required(point, key, path, errors);
    if (value !== undefined) {
      checkText(value, childPath(path, key), errors, DRIVE_LIMITS.longText);
    }
  }
  const drives = required(point, 'drives', path, errors);
  if (drives !== undefined) {
    checkTextList(
      drives,
      childPath(path, 'drives'),
      errors,
      { min: 1, max: DRIVE_LIMITS.openPointDrives },
      (entry, at) => {
        if (typeof entry === 'string' && DRIVE_CODE_PATTERN.test(entry)) {
          return true;
        }
        errors.add(at, 'invalid_value');
        return false;
      },
    );
  }
  const options = required(point, 'options', path, errors);
  if (options !== undefined) {
    checkTextList(
      options,
      childPath(path, 'options'),
      errors,
      DRIVE_LIMITS.openPointOptions,
      (entry, at) => checkText(entry, at, errors, DRIVE_LIMITS.longText),
    );
  }
  checkDecision(point, path, errors);
}

/** The points of a list that passed its checks (the keys in the order of the format). */
function pointsOf(list: JsonObject[]): OpenPoint[] {
  return list.map((point) => {
    const result: OpenPoint = {
      id: point.id as string,
      source: point.source as string,
      drives: [...(point.drives as string[])],
      current: point.current as string,
      question: point.question as string,
      options: [...(point.options as string[])],
      recommendation: point.recommendation as string,
    };
    if (isObject(point.decision)) {
      result.decision = {
        date: point.decision.date as string,
        text: point.decision.text as string,
      };
    }
    return result;
  });
}

/**
 * Reads the open point list `drives/open-points.json`. `null` (no file) is an empty list. Never
 * throws.
 */
export function parseOpenPoints(bytes: Uint8Array | null): OpenPointsResult {
  if (bytes === null) {
    return { ok: true, points: [] };
  }
  const read = readJsonObject(bytes, DRIVE_LIMITS.openPointBytes);
  if (!read.ok) {
    return read;
  }
  const root = read.root;
  const errors = new ErrorList();
  checkKeys(root, ROOT_KEYS, '', errors);
  checkFormatVersion(root, errors);
  const points = required(root, 'points', '', errors);
  const valid: JsonObject[] = [];
  if (points !== undefined) {
    if (!Array.isArray(points)) {
      errors.add('points', 'invalid_value');
    } else if (points.length > DRIVE_LIMITS.openPoints) {
      errors.add('points', 'too_large', { max: DRIVE_LIMITS.openPoints });
    } else {
      const seen = new Set<string>();
      points.forEach((point, index) => {
        const path = `points[${String(index)}]`;
        if (isObject(point)) {
          checkPoint(point, path, seen, errors);
          valid.push(point);
        } else {
          errors.add(path, 'invalid_value');
        }
      });
    }
  }
  checkNfc(root, '', errors);
  if (errors.size > 0) {
    return failure(errors);
  }
  return { ok: true, points: pointsOf(valid) };
}
