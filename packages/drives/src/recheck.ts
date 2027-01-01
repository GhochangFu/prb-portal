import { evaluateCandidate } from './evaluate.js';
import type { AgeResult, CandidateFee, CandidateResult, DriveConfigResult } from './types.js';

/** 1 application for the re-check of a corrigendum (design §8.4). */
export interface RecheckApplication {
  applicationId: string;
  status: 'draft' | 'submitted';
  /** The configuration version of the application. */
  configVersion: number;
  channel: 'online' | 'esahaj';
  /** The values of the application, as `evaluateCandidate` gets them. */
  values: Record<string, unknown>;
  /**
   * R1-153: the day of the submit or of the last edit (`latestDayOf` with the version of the
   * application), so a later re-check gives the same result. Absent: no date is too late.
   */
  day?: string;
  /** R1-92: the values under the new version. Absent: `values`. */
  newValues?: Record<string, unknown>;
  /** R1-92: the day for the new version. Absent: `day`. */
  newDay?: string;
}

/** The fee of the channel of an application: the total in paise, or a code. */
export type RecheckFee = number | { code: string };

/** An application that is not eligible with the new version and was eligible (or unknown) before. */
export interface RecheckNotEligible {
  applicationId: string;
  status: 'draft' | 'submitted';
  ageResult: AgeResult;
  failedRules: string[];
}

/** An application whose fee of its channel is different in the new version. */
export interface RecheckFeeChange {
  applicationId: string;
  status: 'draft' | 'submitted';
  channel: 'online' | 'esahaj';
  oldFee: RecheckFee;
  newFee: RecheckFee;
  /** `newFee - oldFee` in paise. `null` when 1 fee is a code. */
  differencePaise: number | null;
}

export type RecheckResult =
  | {
      ok: true;
      checked: number;
      notEligible: RecheckNotEligible[];
      feeChanges: RecheckFeeChange[];
      /**
       * R1-92: the IDs of the applications that the new version does not refuse and cannot accept
       * as they are: a rule has no result, the form has an error (a new required field), or a new
       * document is necessary.
       */
      undecided: string[];
      /** The IDs of the applications of another configuration version. They are not checked. */
      otherVersion: string[];
    }
  | { ok: false; code: 'different_drive' | 'version_not_newer' | 'invalid_config' };

/** The order of code units (not the order of the locale). */
function compareIds(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

function byId<T extends { applicationId: string }>(list: T[]): T[] {
  return list.sort((a, b) => compareIds(a.applicationId, b.applicationId));
}

/** The fee of a channel. A code has only the key `code`: its parameters can hold values. */
function feeOf(fee: CandidateFee, channel: RecheckApplication['channel']): RecheckFee {
  if ('code' in fee) {
    return { code: fee.code };
  }
  if (channel === 'online') {
    return fee.online;
  }
  return fee.esahaj ?? { code: 'no_esahaj_fee' };
}

function sameFee(a: RecheckFee, b: RecheckFee): boolean {
  if (typeof a === 'number' || typeof b === 'number') {
    return a === b;
  }
  return a.code === b.code;
}

function notEligibleNow(before: CandidateResult, after: CandidateResult): boolean {
  return after.overall === 'not_eligible' && before.overall !== 'not_eligible';
}

/**
 * A rule has no result, the form has an error that the version before did not have, or a document
 * is necessary that the version before did not ask for.
 */
function undecidedNow(before: CandidateResult, after: CandidateResult): boolean {
  if (after.overall !== 'eligible') return after.overall === 'unknown';
  const known = new Set(before.fieldErrors.map((error) => `${error.path} ${error.code}`));
  return (
    after.fieldErrors.some((error) => !known.has(`${error.path} ${error.code}`)) ||
    after.requiredDocuments.some((id) => !before.requiredDocuments.includes(id))
  );
}

/**
 * The re-check of the applications for a corrigendum (design §8.4 point 2): the applications that
 * are not eligible now and the fee differences, from the old to the new version of 1 drive. Only
 * the applications of the old version are checked. The result holds no value of an application.
 * Pure: it changes no input and uses no clock.
 */
export function recheckApplications(
  oldConfig: DriveConfigResult,
  newConfig: DriveConfigResult,
  applications: readonly RecheckApplication[],
): RecheckResult {
  if (!oldConfig.ok || !newConfig.ok) {
    return { ok: false, code: 'invalid_config' };
  }
  if (oldConfig.facts.driveCode !== newConfig.facts.driveCode) {
    return { ok: false, code: 'different_drive' };
  }
  if (newConfig.facts.version <= oldConfig.facts.version) {
    return { ok: false, code: 'version_not_newer' };
  }
  const notEligible: RecheckNotEligible[] = [];
  const feeChanges: RecheckFeeChange[] = [];
  const undecided: string[] = [];
  const otherVersion: string[] = [];
  let checked = 0;
  for (const application of applications) {
    const { applicationId, status, channel } = application;
    if (application.configVersion !== oldConfig.facts.version) {
      otherVersion.push(applicationId);
      continue;
    }
    checked += 1;
    const before = evaluateCandidate(
      oldConfig.rules,
      applicationId,
      application.values,
      application.day,
    );
    const after = evaluateCandidate(
      newConfig.rules,
      applicationId,
      application.newValues ?? application.values,
      application.newDay ?? application.day,
    );
    if (undecidedNow(before, after)) undecided.push(applicationId);
    if (notEligibleNow(before, after)) {
      notEligible.push({
        applicationId,
        status,
        ageResult: after.ageResult,
        failedRules: [...after.failedRules],
      });
    }
    const oldFee = feeOf(before.fee, channel);
    const newFee = feeOf(after.fee, channel);
    if (!sameFee(oldFee, newFee)) {
      const differencePaise =
        typeof oldFee === 'number' && typeof newFee === 'number' ? newFee - oldFee : null;
      feeChanges.push({ applicationId, status, channel, oldFee, newFee, differencePaise });
    }
  }
  return {
    ok: true,
    checked,
    notEligible: byId(notEligible),
    feeChanges: byId(feeChanges),
    undecided: undecided.sort(compareIds),
    otherVersion: otherVersion.sort(compareIds),
  };
}
