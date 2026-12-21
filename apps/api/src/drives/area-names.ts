// R1-87 (planner decisions P4 and P9): the master names of the districts and the subdivisions,
// for the text of a rule on an area field. Only @prb/profile reads the master tables; this file
// has no SQL text and no import of kysely (TC-R1-13-31). The names are read at the first call that
// needs them, so a request reads the masters at most 1 time, and a request with no area drive
// does not read them.
import type { AreaNames } from '@prb/eligibility';
import { listAreaMasters, type MasterItem } from '@prb/profile';
import type { LocalText, RuleConfig } from '@prb/rules';
import type { AccountRuntime } from '../account/account.runtime.js';

/** Reads the names at the first call that needs them; 1 read of the masters for 1 request. */
export interface AreaNameReader {
  /** undefined: the rules have no profileAreas (no read). */
  namesFor(rules: RuleConfig): Promise<AreaNames | undefined>;
}

function byCode(items: readonly MasterItem[]): ReadonlyMap<string, LocalText> {
  return new Map(items.map((item) => [item.code, { en: item.nameEn, bn: item.nameBn }]));
}

/** `db`: prb_central as prb_app. Uses listAreaMasters of @prb/profile. */
export function areaNameReader(db: AccountRuntime['db']): AreaNameReader {
  // A failed read is not kept: the caller leaves out its drive, and the next drive reads again.
  let names: Promise<AreaNames> | undefined;
  return {
    async namesFor(rules) {
      if (rules.profileAreas === undefined || rules.profileAreas.length === 0) return undefined;
      names ??= listAreaMasters(db).then(
        (masters) => ({
          districts: byCode(masters.districts),
          subdivisions: byCode(masters.subdivisions),
        }),
        (error: unknown) => {
          names = undefined;
          throw error;
        },
      );
      return names;
    },
  };
}
