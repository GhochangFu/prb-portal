'use client';
// The state of an address and the 2 fields that depend on it (TC-R1-12-69): District and Police
// station. The lists come from the masters routes of C. No state: the 2 fields are disabled
// selects. West Bengal: 2 dependent selects with the master rows. Another state: 2 text fields.
// A change of a field empties the fields under it: they get a new React key, so they have no
// value. A stored code that is not in its list (an inactive row) shows as no selection. A list
// that does not load shows a notice, and its select stays disabled. The permanent address has a
// second state select directly after the state (R1-61 P6): the same list, empty at the start and
// after each change of the state. Layout A (R1-78, lead decision L3): the component gives the
// cells of the field grid of its parent: the notice (3 columns), the state, the confirmation, the
// district and the police station (selects: 1 column each; text fields of another state: 2), then
// the other fields of the address. Each cell has the React key of its field.
import { WEST_BENGAL_STATE_CODE } from '@prb/profile/rules';
import {
  FieldGridItem,
  Notice,
  ReadOnlyField,
  SelectField,
  TextField,
  t,
  type Lang,
} from '@prb/ui';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { loadMasters, type MasterOption, type MastersPath } from '../../lib/candidate-api.client';

// The stored place of an address. '' is "no value".
export interface AddressPlace {
  stateCode: string;
  districtCode: string;
  policeStationCode: string;
  districtName: string;
  policeStationName: string;
}

export interface MasterSelectsProps {
  lang: Lang;
  prefix: string; // the prefix of the names and ids, for example permanent
  stored: AddressPlace | undefined;
  errorOf: (field: string) => string | undefined;
  /** The name and id of the select that confirms the state. undefined: no such select. */
  confirmName?: string | undefined;
  /**
   * R1-93 (owner answer Q7 b): the locked state of permanent residence, with its name in the
   * language of the page. The state is then a read-only value with hidden inputs (the state, and
   * the confirmation when confirmName is given), and the form has no state select.
   */
  locked?: { code: string; name: string } | undefined;
  /** The other cells of the address (FieldGridItem elements), in the same grid as the selects. */
  children?: ReactNode;
}

// A list: undefined while it loads (or when there is no list to load), 'failed' when it did not
// load.
type List = readonly MasterOption[] | 'failed' | undefined;

// The list of 1 path.
interface Loaded {
  path: MastersPath;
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

// Loads the list of the path. undefined: no list. A list that comes after the path changed is
// not used.
function useList(path: MastersPath | undefined): List {
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined);
  useEffect(() => {
    if (path === undefined) return undefined;
    let live = true;
    void loadMasters(path).then((list) => {
      if (live) setLoaded({ path, list: list ?? 'failed' });
    });
    return () => {
      live = false;
    };
  }, [path]);
  return path !== undefined && loaded?.path === path ? loaded.list : undefined;
}

export function MasterSelects({
  lang,
  prefix,
  stored,
  errorOf,
  confirmName,
  locked,
  children,
}: MasterSelectsProps): ReactElement {
  const [state, setState] = useState(locked?.code ?? stored?.stateCode ?? '');
  const [district, setDistrict] = useState(stored?.districtCode ?? '');
  const [station, setStation] = useState(stored?.policeStationCode ?? '');

  // A locked state needs no list of the states.
  const states = useList(locked === undefined ? 'states' : undefined);
  const stateValue = locked === undefined ? known(states, state) : locked.code;
  const westBengal = stateValue === WEST_BENGAL_STATE_CODE;
  const districts = useList(westBengal ? 'districts' : undefined);
  const districtValue = known(districts, district);
  const stations = useList(
    districtValue === '' ? undefined : `districts/${districtValue}/police-stations`,
  );
  const stationValue = known(stations, station);

  const options = (list: List): { value: string; label: string }[] =>
    rowsOf(list).map((item) => ({
      value: item.code,
      label: lang === 'bn' ? item.nameBn : item.nameEn,
    }));
  const ready = (list: List): string =>
    list === undefined ? 'wait' : list === 'failed' ? 'failed' : 'ready';
  const failed = [states, districts, stations].includes('failed');
  const usable = (list: List): boolean => list !== undefined && list !== 'failed';

  // A select of a lower field: District or Police station.
  const select = (
    field: 'districtCode' | 'policeStationCode',
    list: List,
    value: string,
    key: string,
    onValueChange: (value: string) => void,
  ): ReactElement => {
    const name = field === 'districtCode' ? 'district' : 'policeStation';
    return (
      <FieldGridItem key={key}>
        <SelectField
          key={key}
          id={`${prefix}-${field}`}
          name={`${prefix}.${field}`}
          icon={field === 'policeStationName' ? 'shield' : undefined}
          lang={lang}
          required
          disabled={!usable(list)}
          label={t(lang, `profile.field.${name}`)}
          placeholder={t(lang, `profile.select.${name}`)}
          options={options(list)}
          defaultValue={value}
          error={errorOf(`${prefix}-${field}`)}
          onValueChange={onValueChange}
        />
      </FieldGridItem>
    );
  };

  // A text field of a lower field in another state. The stored name shows only for the stored
  // state.
  const text = (field: 'districtName' | 'policeStationName'): ReactElement => (
    <FieldGridItem key={`${field}-${stateValue}`} span={2}>
      <TextField
        key={`${field}-${stateValue}`}
        id={`${prefix}-${field}`}
        name={`${prefix}.${field}`}
        icon={field === 'policeStationName' ? 'shield' : undefined}
        lang={lang}
        required
        label={t(
          lang,
          field === 'districtName' ? 'profile.field.district' : 'profile.field.policeStation',
        )}
        defaultValue={stateValue === stored?.stateCode ? stored[field] : ''}
        error={errorOf(`${prefix}-${field}`)}
      />
    </FieldGridItem>
  );

  let lower: ReactElement;
  if (stateValue === '') {
    lower = (
      <>
        {select('districtCode', undefined, '', 'district-none', setDistrict)}
        {select('policeStationCode', undefined, '', 'station-none', setStation)}
      </>
    );
  } else if (westBengal) {
    lower = (
      <>
        {select(
          'districtCode',
          districts,
          districtValue,
          `district-${stateValue}-${ready(districts)}`,
          (value) => {
            setDistrict(value);
            setStation('');
          },
        )}
        {select(
          'policeStationCode',
          stations,
          stationValue,
          `station-${stateValue}-${districtValue}-${ready(stations)}`,
          setStation,
        )}
      </>
    );
  } else {
    lower = (
      <>
        {text('districtName')}
        {text('policeStationName')}
      </>
    );
  }

  return (
    <>
      {failed ? (
        <FieldGridItem span={3}>
          <Notice tone="danger" announce>
            {t(lang, 'profile.mastersFailed')}
          </Notice>
        </FieldGridItem>
      ) : null}
      {locked !== undefined ? (
        // The locked state takes the 2 cells of the state and its confirmation: the rows of the
        // form stay as they are.
        <FieldGridItem key="state-locked" span={2}>
          <div id={`${prefix}-stateCode`} tabIndex={-1}>
            <input type="hidden" name={`${prefix}.stateCode`} value={locked.code} />
            {confirmName === undefined ? null : (
              <input type="hidden" name={confirmName} value={locked.code} />
            )}
            <ReadOnlyField
              lang={lang}
              label={t(lang, 'profile.field.state')}
              value={locked.name}
              icon="pin"
              hint={t(lang, 'profile.hint.stateLocked')}
            />
          </div>
        </FieldGridItem>
      ) : (
        <FieldGridItem key={`state-${ready(states)}`}>
          <SelectField
            key={`state-${ready(states)}`}
            id={`${prefix}-stateCode`}
            name={`${prefix}.stateCode`}
            lang={lang}
            required
            disabled={!usable(states)}
            label={t(lang, 'profile.field.state')}
            placeholder={t(lang, 'profile.select.state')}
            options={options(states)}
            defaultValue={stateValue}
            error={errorOf(`${prefix}-stateCode`)}
            onValueChange={(value) => {
              setState(value);
              setDistrict('');
              setStation('');
            }}
          />
        </FieldGridItem>
      )}
      {confirmName === undefined || locked !== undefined ? null : (
        <FieldGridItem key={`confirm-${state}-${ready(states)}`}>
          <SelectField
            key={`confirm-${state}-${ready(states)}`}
            id={confirmName}
            name={confirmName}
            lang={lang}
            required
            disabled={!usable(states)}
            label={t(lang, 'profile.field.confirmState')}
            placeholder={t(lang, 'profile.select.state')}
            options={options(states)}
            defaultValue=""
            error={errorOf(confirmName)}
          />
        </FieldGridItem>
      )}
      {lower}
      {children}
    </>
  );
}
