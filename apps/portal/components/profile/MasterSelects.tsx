'use client';
// The 3 dependent selects of an address: District, Subdivision and Police station (TC-R1-12-69).
// The lists come from the masters routes of C. A change of a select empties the selects under it:
// they get a new React key, so they have no selected value. A stored code that is not in the list
// (an inactive row) shows as no selection. A list that does not load shows a notice, and its select
// stays disabled.
import { Notice, SelectField, t, type Lang } from '@prb/ui';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { loadMasters, type MasterOption, type MastersPath } from '../../lib/candidate-api.client';

export interface MasterCodes {
  districtCode: string;
  subdivisionCode: string;
  policeStationCode: string;
}

export interface MasterSelectsProps {
  lang: Lang;
  prefix: string; // the prefix of the names and ids, for example permanent
  stored: MasterCodes | undefined;
  errorOf: (field: string) => string | undefined;
  /** The other fields of the address, in the same grid as the selects. */
  children?: ReactNode;
}

// A list: undefined while it loads, 'failed' when it did not load.
type List = readonly MasterOption[] | 'failed' | undefined;

// The list of the children of 1 parent code.
interface Children {
  parent: string;
  list: readonly MasterOption[] | 'failed';
}

// The rows of a list that loaded, else no row.
function rowsOf(list: List): readonly MasterOption[] {
  return list === undefined || list === 'failed' ? [] : list;
}

// The code when the list has it, else ''.
function known(list: List, code: string): string {
  return rowsOf(list).some((item) => item.code === code) ? code : '';
}

// Loads the list of the path when the parent code is not ''. A list that comes after the parent
// changed is not used.
function useChildren(parent: string, path: (code: string) => MastersPath): List {
  const [loaded, setLoaded] = useState<Children | undefined>(undefined);
  useEffect(() => {
    if (parent === '') return undefined;
    let live = true;
    void loadMasters(path(parent)).then((list) => {
      if (live) setLoaded({ parent, list: list ?? 'failed' });
    });
    return () => {
      live = false;
    };
    // path is a fixed function of the caller.
  }, [parent, path]);
  return parent !== '' && loaded?.parent === parent ? loaded.list : undefined;
}

const subdivisionsOf = (code: string): MastersPath => `districts/${code}/subdivisions`;
const stationsOf = (code: string): MastersPath => `subdivisions/${code}/police-stations`;

export function MasterSelects({
  lang,
  prefix,
  stored,
  errorOf,
  children,
}: MasterSelectsProps): ReactElement {
  const [districts, setDistricts] = useState<List>(undefined);
  const [district, setDistrict] = useState(stored?.districtCode ?? '');
  const [subdivision, setSubdivision] = useState(stored?.subdivisionCode ?? '');
  const [station, setStation] = useState(stored?.policeStationCode ?? '');

  useEffect(() => {
    let live = true;
    void loadMasters('districts').then((list) => {
      if (live) setDistricts(list ?? 'failed');
    });
    return () => {
      live = false;
    };
  }, []);

  const districtValue = known(districts, district);
  const subdivisions = useChildren(districtValue, subdivisionsOf);
  const subdivisionValue = known(subdivisions, subdivision);
  const stations = useChildren(subdivisionValue, stationsOf);
  const stationValue = known(stations, station);

  const options = (list: List): { value: string; label: string }[] =>
    rowsOf(list).map((item) => ({
      value: item.code,
      label: lang === 'bn' ? item.nameBn : item.nameEn,
    }));
  const ready = (list: List): string =>
    list === undefined ? 'wait' : list === 'failed' ? 'failed' : 'ready';
  const failed = [districts, subdivisions, stations].includes('failed');

  return (
    <>
      {failed ? (
        <Notice tone="danger" announce>
          {t(lang, 'profile.mastersFailed')}
        </Notice>
      ) : null}
      <div className="rb-grid-2">
        <SelectField
          key={`district-${ready(districts)}`}
          id={`${prefix}-districtCode`}
          name={`${prefix}.districtCode`}
          lang={lang}
          required
          disabled={districts === 'failed'}
          label={t(lang, 'profile.field.district')}
          placeholder={t(lang, 'profile.select.district')}
          options={options(districts)}
          defaultValue={districtValue}
          error={errorOf(`${prefix}-districtCode`)}
          onValueChange={(value) => {
            setDistrict(value);
            setSubdivision('');
            setStation('');
          }}
        />
        <SelectField
          key={`subdivision-${districtValue}-${ready(subdivisions)}`}
          id={`${prefix}-subdivisionCode`}
          name={`${prefix}.subdivisionCode`}
          lang={lang}
          required
          disabled={subdivisions === undefined || subdivisions === 'failed'}
          label={t(lang, 'profile.field.subdivision')}
          placeholder={t(lang, 'profile.select.subdivision')}
          options={options(subdivisions)}
          defaultValue={subdivisionValue}
          error={errorOf(`${prefix}-subdivisionCode`)}
          onValueChange={(value) => {
            setSubdivision(value);
            setStation('');
          }}
        />
        <SelectField
          key={`station-${subdivisionValue}-${ready(stations)}`}
          id={`${prefix}-policeStationCode`}
          name={`${prefix}.policeStationCode`}
          lang={lang}
          required
          disabled={stations === undefined || stations === 'failed'}
          label={t(lang, 'profile.field.policeStation')}
          placeholder={t(lang, 'profile.select.policeStation')}
          options={options(stations)}
          defaultValue={stationValue}
          error={errorOf(`${prefix}-policeStationCode`)}
          onValueChange={setStation}
        />
        {children}
      </div>
    </>
  );
}
