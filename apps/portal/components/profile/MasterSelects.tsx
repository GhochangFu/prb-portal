'use client';
// The 3 dependent selects of an address: District, Subdivision and Police station (TC-R1-12-69).
// The lists come from the masters routes of C. A change of a select empties the selects under it:
// they get a new React key, so they have no selected value. A stored code that is not in the list
// (an inactive row) shows as no selection.
import { SelectField, t, type Lang } from '@prb/ui';
import { useEffect, useState, type ReactElement } from 'react';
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
}

// The list of the children of 1 parent code.
interface Children {
  parent: string;
  list: readonly MasterOption[];
}

// The code when the list has it, else ''.
function known(list: readonly MasterOption[] | undefined, code: string): string {
  return list?.some((item) => item.code === code) === true ? code : '';
}

// Loads the list of the path when the parent code is not '' (each error gives an empty list). A
// list that comes after the parent changed is not used.
function useChildren(
  parent: string,
  path: (code: string) => MastersPath,
): readonly MasterOption[] | undefined {
  const [loaded, setLoaded] = useState<Children | undefined>(undefined);
  useEffect(() => {
    if (parent === '') return undefined;
    let live = true;
    void loadMasters(path(parent)).then((list) => {
      if (live) setLoaded({ parent, list: list ?? [] });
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

export function MasterSelects({ lang, prefix, stored, errorOf }: MasterSelectsProps): ReactElement {
  const [districts, setDistricts] = useState<readonly MasterOption[] | undefined>(undefined);
  const [district, setDistrict] = useState(stored?.districtCode ?? '');
  const [subdivision, setSubdivision] = useState(stored?.subdivisionCode ?? '');
  const [station, setStation] = useState(stored?.policeStationCode ?? '');

  useEffect(() => {
    let live = true;
    void loadMasters('districts').then((list) => {
      if (live) setDistricts(list ?? []);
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

  const options = (list: readonly MasterOption[] | undefined): { value: string; label: string }[] =>
    (list ?? []).map((item) => ({
      value: item.code,
      label: lang === 'bn' ? item.nameBn : item.nameEn,
    }));
  const ready = (list: readonly MasterOption[] | undefined): string =>
    list === undefined ? 'wait' : 'ready';

  return (
    <>
      <SelectField
        key={`district-${ready(districts)}`}
        id={`${prefix}-districtCode`}
        name={`${prefix}.districtCode`}
        lang={lang}
        required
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
        disabled={subdivisions === undefined}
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
        disabled={stations === undefined}
        label={t(lang, 'profile.field.policeStation')}
        placeholder={t(lang, 'profile.select.policeStation')}
        options={options(stations)}
        defaultValue={stationValue}
        error={errorOf(`${prefix}-policeStationCode`)}
        onValueChange={setStation}
      />
    </>
  );
}
