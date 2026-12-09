import { evaluateCondition } from './conditions.js';
import type { UsableValue } from './conditions.js';
import { formatIsoDate, minusYears, parseIsoDate } from './dates.js';
import type { CivilDate } from './dates.js';
import type { AgeBand, RuleConfig, RuleResult, ServiceLength } from './types.js';

type Used = ReadonlyMap<string, UsableValue>;

/** Largest number of service years for which the rules give a result (owner decision O4). */
const MAX_SERVICE_YEARS = 1000;

/**
 * The value of the service years of a band, or null when it is not a usable number. Owner decision
 * O4 (2026-12-08, R1-10 PR #36), the legacy whole-years rule: the service of a band is its whole
 * years only; the months and the days of the service are not read.
 */
function readServiceYears(band: AgeBand, used: Used): number | null {
  const field = band.serviceFields?.years;
  const years = field === undefined ? undefined : used.get(field);
  return typeof years === 'number' ? years : null;
}

/** True when the years are whole, not negative and not more than the largest number. */
function isSafeYears(years: number): boolean {
  return Number.isInteger(years) && years >= 0 && years <= MAX_SERVICE_YEARS;
}

/** The rule `min_service`: the whole years of service are at least the years of the limit. */
function minServiceRule(limit: ServiceLength, years: number | null): RuleResult {
  let outcome: RuleResult['outcome'] = 'unknown';
  if (years !== null && isSafeYears(years)) {
    outcome = years >= limit.years ? 'meets' : 'does_not_meet';
  }
  return {
    ruleId: 'min_service',
    outcome,
    value: years === null ? null : { years },
    limits: { years: limit.years, months: limit.months, days: limit.days },
  };
}

/** True when the band has a service rule (`min_service` or `min_age_after_service`). */
function hasServiceRules(band: AgeBand): boolean {
  return band.minService !== undefined || band.minAgeAfterService !== undefined;
}

/** The limits of a band on the reference date. */
function bandLimits(band: AgeBand, reference: CivilDate): { after: string; before: string } {
  return {
    after: formatIsoDate(minusYears(reference, band.maxYears, 'forward')),
    before: formatIsoDate(minusYears(reference, band.minYears, 'back')),
  };
}

/**
 * The normal band of a candidate with a service claim: the first band after `index` that has no
 * service rule and whose `when` is true. `null` when there is none, or when the `when` of the first
 * such band is unknown.
 */
function normalBand(bands: readonly AgeBand[], index: number, used: Used): AgeBand | null {
  for (const band of bands.slice(index + 1)) {
    if (hasServiceRules(band)) {
      continue;
    }
    const applies = evaluateCondition(band.when, used);
    if (applies === false) {
      continue;
    }
    return applies === true ? band : null;
  }
  return null;
}

function bandRules(
  band: AgeBand,
  reference: CivilDate,
  birthDate: string | null,
  used: Used,
): RuleResult[] {
  const { after, before } = bandLimits(band, reference);
  const rules: RuleResult[] = [
    {
      ruleId: 'age',
      bandId: band.id,
      outcome:
        birthDate === null
          ? 'unknown'
          : after <= birthDate && birthDate <= before
            ? 'meets'
            : 'does_not_meet',
      value: birthDate,
      limits: { bornOnOrAfter: after, bornOnOrBefore: before },
    },
  ];
  const years = readServiceYears(band, used);
  if (band.minService !== undefined) {
    rules.push(minServiceRule(band.minService, years));
  }
  if (band.minAgeAfterService !== undefined) {
    rules.push(minAgeAfterService(band.minAgeAfterService, reference, birthDate, years));
  }
  return rules;
}

/**
 * The rule `min_age_after_service`: the age in whole years on the reference date minus the whole
 * years of service is at least `minYears`. That is: born on or before the reference date minus
 * `minYears` + the years of service (29 February goes back to 28 February, as for the bands).
 */
function minAgeAfterService(
  minYears: number,
  reference: CivilDate,
  birthDate: string | null,
  years: number | null,
): RuleResult {
  if (years === null || !isSafeYears(years)) {
    return {
      ruleId: 'min_age_after_service',
      outcome: 'unknown',
      value: null,
      limits: { minYears, bornOnOrBefore: null },
    };
  }
  const before = formatIsoDate(minusYears(reference, minYears + years, 'back'));
  return {
    ruleId: 'min_age_after_service',
    outcome: birthDate === null ? 'unknown' : birthDate <= before ? 'meets' : 'does_not_meet',
    value: birthDate === null ? null : { birthDate, serviceYears: years },
    limits: { minYears, bornOnOrBefore: before },
  };
}

/**
 * The age rules of a candidate: the rule `age` and, when the band has them, `min_service` and
 * `min_age_after_service`. The first band whose `when` is true applies; when it has service rules
 * and the birth date is inside the normal band (see `normalBand`), the normal band applies. A
 * configuration without `age` gives an empty list.
 */
export function evaluateAge(config: RuleConfig, used: Used): RuleResult[] {
  const age = config.age;
  if (age === undefined) {
    return [];
  }
  const rawBirth = used.get(age.birthDateField);
  const birthDate =
    typeof rawBirth === 'string' && parseIsoDate(rawBirth) !== null ? rawBirth : null;
  const reference = parseIsoDate(age.referenceDate);
  for (const [index, band] of age.bands.entries()) {
    const applies = evaluateCondition(band.when, used);
    if (applies === false) {
      continue;
    }
    if (applies === null || reference === null) {
      return [{ ruleId: 'age', bandId: null, outcome: 'unknown', value: birthDate, limits: null }];
    }
    // Owner rule O4 "normal band wins" (2026-12-09, R1-10 PR #36): a service band only extends
    // the upper age limit. A birth date inside the normal band of the candidate meets the age
    // check whatever the service claim, and the service rules do not apply.
    const normal = hasServiceRules(band) ? normalBand(age.bands, index, used) : null;
    if (normal !== null && birthDate !== null) {
      const { after, before } = bandLimits(normal, reference);
      if (after <= birthDate && birthDate <= before) {
        return bandRules(normal, reference, birthDate, used);
      }
    }
    return bandRules(band, reference, birthDate, used);
  }
  return [
    {
      ruleId: 'age',
      bandId: null,
      outcome: 'does_not_meet',
      reason: 'no_band',
      value: birthDate,
      limits: null,
    },
  ];
}
