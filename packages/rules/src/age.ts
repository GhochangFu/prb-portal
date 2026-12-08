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

/**
 * The start of a service of this length: the reference date minus the years, then the months, then
 * the days. The values need not be normalised (14 months and 400 days are valid).
 */
function serviceStart(reference: CivilDate, service: Service): CivilDate {
  return minusDays(
    minusMonths(minusYears(reference, service.years, 'back'), service.months),
    service.days,
  );
}

/** True when date `a` is on or before date `b`. */
function onOrBefore(a: CivilDate, b: CivilDate): boolean {
  if (a.y !== b.y) {
    return a.y < b.y;
  }
  if (a.m !== b.m) {
    return a.m < b.m;
  }
  return a.d <= b.d;
}

/** The rule `min_service`: the service starts on or before the start of the limit. */
function minServiceRule(limit: Service, reference: CivilDate, service: Service | null): RuleResult {
  let outcome: RuleResult['outcome'] = 'unknown';
  if (service !== null && isSafeService(service)) {
    outcome = onOrBefore(serviceStart(reference, service), serviceStart(reference, limit))
      ? 'meets'
      : 'does_not_meet';
  }
  return {
    ruleId: 'min_service',
    outcome,
    value:
      service === null
        ? null
        : { years: service.years, months: service.months, days: service.days },
    limits: { years: limit.years, months: limit.months, days: limit.days },
  };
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
          : after <= birthDate && birthDate <= before
            ? 'meets'
            : 'does_not_meet',
      value: birthDate,
      limits: { bornOnOrAfter: after, bornOnOrBefore: before },
    },
  ];
  const service = readService(band, used);
  if (band.minService !== undefined) {
    rules.push(minServiceRule(band.minService, reference, service));
  }
  if (band.minAgeAfterService !== undefined) {
    rules.push(minAgeAfterService(band.minAgeAfterService, reference, birthDate, service));
  }
  return rules;
}

/** The rule `min_age_after_service` when the service start cannot be found. */
function unknownAfterService(minYears: number): RuleResult {
  return {
    ruleId: 'min_age_after_service',
    outcome: 'unknown',
    value: null,
    limits: { minYears, bornOnOrBefore: null },
  };
}

function minAgeAfterService(
  minYears: number,
  reference: CivilDate,
  birthDate: string | null,
  service: Service | null,
): RuleResult {
  if (service === null || !isSafeService(service)) {
    return unknownAfterService(minYears);
  }
  const start = serviceStart(reference, service);
  const before = minusYears(start, minYears, 'back');
  if (before.y < 1) {
    return unknownAfterService(minYears);
  }
  const beforeText = formatIsoDate(before);
  return {
    ruleId: 'min_age_after_service',
    outcome: birthDate === null ? 'unknown' : birthDate <= beforeText ? 'meets' : 'does_not_meet',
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
