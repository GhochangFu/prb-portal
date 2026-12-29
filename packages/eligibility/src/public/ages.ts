// The age limits of 1 advertisement in a short form (R1-146). A drive can have 1 band for each year
// of service: "the limit of the category plus the completed years of service, with a highest age".
// The page then shows 1 row with this rule and an example, not 1 row for each year.
import type { AgeBand, Condition } from '@prb/rules';

/** The number field with the completed years of service (EFR). */
const SERVICE_YEARS = 'service_years';

/** The rule of a run of bands: `base` + the years, but not more than `cap`. */
export interface ServiceRun {
  base: number;
  cap: number;
  /** The years of service of the example. */
  exampleYears: number;
}

export interface ShortBand {
  band: AgeBand;
  /** Present: the band stands for a run of bands, and its `when` has no years of service. */
  run?: ServiceRun;
}

interface YearBand {
  years: number;
  last: boolean;
  rest: Condition[];
}

/** The years of a band "... and years of service is n (or more)", or null for a different band. */
function yearBandOf({ when, minService, minAgeAfterService }: AgeBand): YearBand | null {
  if (when?.op !== 'all' || minService !== undefined || minAgeAfterService !== undefined) {
    return null;
  }
  const rest: Condition[] = [];
  const found: { years: number; last: boolean }[] = [];
  for (const part of when.of) {
    if (
      (part.op === 'eq' || part.op === 'gte') &&
      part.field === SERVICE_YEARS &&
      typeof part.value === 'number'
    ) {
      found.push({ years: part.value, last: part.op === 'gte' });
    } else {
      rest.push(part);
    }
  }
  const [year] = found;
  return year === undefined || found.length > 1 || rest.length === 0 ? null : { ...year, rest };
}

/** The number of bands from `start` that are exactly 1 run (0, 1, 2, ... n or more), or 0. */
function runLength(bands: readonly AgeBand[], start: number): number {
  const first = bands[start];
  const firstYear = first === undefined ? null : yearBandOf(first);
  if (first === undefined || firstYear === null) return 0;
  const group = JSON.stringify(firstYear.rest);
  for (let index = 0; start + index < bands.length; index += 1) {
    const band = bands[start + index];
    const year = band === undefined ? null : yearBandOf(band);
    if (
      band === undefined ||
      year === null ||
      year.years !== index ||
      JSON.stringify(year.rest) !== group ||
      band.minYears !== first.minYears ||
      band.maxYears !== first.maxYears + index
    ) {
      return 0;
    }
    if (year.last) return index + 1;
  }
  return 0;
}

/** The bands, with 1 band in place of each run of 3 or more bands on the years of service. */
export function shortBands(bands: readonly AgeBand[]): ShortBand[] {
  const short: ShortBand[] = [];
  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index];
    if (band === undefined) continue;
    const length = runLength(bands, index);
    const last = bands[index + length - 1];
    const year = yearBandOf(band);
    if (length < 3 || last === undefined || year === null) {
      short.push({ band });
      continue;
    }
    const [only, ...more] = year.rest;
    const when: Condition =
      only !== undefined && more.length === 0 ? only : { op: 'all', of: year.rest };
    short.push({
      band: { ...band, when, maxYears: last.maxYears },
      run: { base: band.maxYears, cap: last.maxYears, exampleYears: Math.min(3, length - 2) },
    });
    index += length - 1;
  }
  return short;
}
