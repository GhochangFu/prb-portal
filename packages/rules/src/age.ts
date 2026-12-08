import { evaluateCondition } from './conditions.js';
import type { UsableValue } from './conditions.js';
import { formatIsoDate, minusDays, minusMonths, minusYears, parseIsoDate } from './dates.js';
import type { CivilDate } from './dates.js';
import type { AgeBand, RuleConfig, RuleResult } from './types.js';

type Used = ReadonlyMap<string, UsableValue>;

/** Largest service values for which the date arithmetic is safe (loop size and year range). */
const MAX_SERVICE_YEARS = 1000;
const MAX_SERVICE_MONTHS = 12_000;
const MAX_SERVICE_DAYS = 366_000;

interface Service {
  years: number;
  months: number;
  days: number;
}

/** The usable service values of a band, or null when 1 of them is not usable. */
function readService(band: AgeBand, used: Used): Service | null {
  const fields = band.serviceFields;
  if (fields === undefined) {
    return null;
  }
  const years = used.get(fields.years);
  const months = used.get(fields.months);
  const days = used.get(fields.days);
  if (typeof years !== 'number' || typeof months !== 'number' || typeof days !== 'number') {
    return null;
  }
  return { years, months, days };
}

/** True when the 3 numbers are whole, not negative and small enough for the date arithmetic. */
function isSafeService(service: Service): boolean {
  return (
    Number.isInteger(service.years) &&
    Number.isInteger(service.months) &&
    Number.isInteger(service.days) &&
    service.years >= 0 &&
    service.months >= 0 &&
    service.days >= 0 &&
    service.years <= MAX_SERVICE_YEARS &&
    service.months <= MAX_SERVICE_MONTHS &&
    service.days <= MAX_SERVICE_DAYS
  );
}

/** Service length is equal to or more than the limit, compared as years, months, days. */
function serviceMeets(service: Service, limit: Service): boolean {
  if (service.years !== limit.years) {
    return service.years > limit.years;
  }
  if (service.months !== limit.months) {
    return service.months > limit.months;
  }
  return service.days >= limit.days;
}

/** Compares 2 ISO dates of the same form as text. */
function isOnOrBefore(date: string, limit: string): boolean {
  return date <= limit;
}

function bandRules(
  band: AgeBand,
  reference: CivilDate,
  birthDate: string | null,
  used: Used,
): RuleResult[] {
  const after = formatIsoDate(minusYears(reference, band.maxYears, 'forward'));
  const before = formatIsoDate(minusYears(reference, band.minYears, 'back'));
  const rules: RuleResult[] = [
    {
      ruleId: 'age',
      bandId: band.id,
      outcome:
        birthDate === null
          ? 'unknown'
          : after <= birthDate && isOnOrBefore(birthDate, before)
            ? 'meets'
            : 'does_not_meet',
      value: birthDate,
      limits: { bornOnOrAfter: after, bornOnOrBefore: before },
    },
  ];
  const service = readService(band, used);
  if (band.minService !== undefined) {
    const limit = band.minService;
    rules.push({
      ruleId: 'min_service',
      outcome:
        service === null ? 'unknown' : serviceMeets(service, limit) ? 'meets' : 'does_not_meet',
      value:
        service === null
          ? null
          : { years: service.years, months: service.months, days: service.days },
      limits: { years: limit.years, months: limit.months, days: limit.days },
    });
  }
  if (band.minAgeAfterService !== undefined) {
    rules.push(minAgeAfterService(band.minAgeAfterService, reference, birthDate, service));
  }
  return rules;
}

function minAgeAfterService(
  minYears: number,
  reference: CivilDate,
  birthDate: string | null,
  service: Service | null,
): RuleResult {
  if (service === null || !isSafeService(service)) {
    return {
      ruleId: 'min_age_after_service',
      outcome: 'unknown',
      value: null,
      limits: { minYears, bornOnOrBefore: null },
    };
  }
  const start = minusDays(
    minusMonths(minusYears(reference, service.years, 'back'), service.months),
    service.days,
  );
  const before = minusYears(start, minYears, 'back');
  if (before.y < 1) {
    return {
      ruleId: 'min_age_after_service',
      outcome: 'unknown',
      value: null,
      limits: { minYears, bornOnOrBefore: null },
    };
  }
  const beforeText = formatIsoDate(before);
  return {
    ruleId: 'min_age_after_service',
    outcome:
      birthDate === null
        ? 'unknown'
        : isOnOrBefore(birthDate, beforeText)
          ? 'meets'
          : 'does_not_meet',
    value: birthDate === null ? null : { birthDate, serviceStart: formatIsoDate(start) },
    limits: { minYears, bornOnOrBefore: beforeText },
  };
}

/**
 * The age rules of a candidate: the rule `age` and, when the band has them, `min_service` and
 * `min_age_after_service`. A configuration without `age` gives an empty list.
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
  for (const band of age.bands) {
    const applies = evaluateCondition(band.when, used);
    if (applies === false) {
      continue;
    }
    if (applies === null || reference === null) {
      return [{ ruleId: 'age', bandId: null, outcome: 'unknown', value: birthDate, limits: null }];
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
