'use client';
// R1-93 (owner answer Q7 b, 2026-12-22): the state of permanent residence at the start of the
// personal form. No locked state: a warning that the state cannot change after the save, the state
// select and its confirmation select (the list of the active states). A locked state: a read-only
// value with a hint, and no input (the body then has no state). The 2 selects are in 1 field grid
// of their own, before the grid of the other personal fields.
import type { MasterView } from '@prb/profile';
import {
  FieldGrid,
  FieldGridItem,
  Notice,
  ReadOnlyField,
  SelectField,
  t,
  type Lang,
} from '@prb/ui';
import { useEffect, useState, type ReactElement } from 'react';
import { loadMasters, type MasterOption } from '../../lib/candidate-api.client';

export const STATE_FIELD = 'permanentStateCode';
export const CONFIRM_FIELD = 'confirmPermanentStateCode';

export interface ResidenceStateFieldsProps {
  lang: Lang;
  /** The locked state of permanent residence; null: no state yet. */
  locked: MasterView | null;
  errorOf: (field: string) => string | undefined;
  /** Runs with the selected state ('' for no state). */
  onStateChange: (stateCode: string) => void;
}

export function ResidenceStateFields({
  lang,
  locked,
  errorOf,
  onStateChange,
}: ResidenceStateFieldsProps): ReactElement {
  // undefined while the list loads, 'failed' when it did not load.
  const [states, setStates] = useState<readonly MasterOption[] | 'failed' | undefined>(undefined);
  const [state, setState] = useState('');
  useEffect(() => {
    if (locked !== null) return undefined;
    let live = true;
    void loadMasters('states').then((list) => {
      if (live) setStates(list ?? 'failed');
    });
    return () => {
      live = false;
    };
  }, [locked]);

  if (locked !== null) {
    return (
      <FieldGrid>
        <FieldGridItem span={2}>
          <ReadOnlyField
            lang={lang}
            label={t(lang, 'profile.field.permanentState')}
            value={lang === 'bn' ? locked.nameBn : locked.nameEn}
            icon="pin"
            hint={t(lang, 'profile.hint.stateLocked')}
          />
        </FieldGridItem>
      </FieldGrid>
    );
  }

  const ready = states !== undefined && states !== 'failed';
  const options = (ready ? states : []).map((item) => ({
    value: item.code,
    label: lang === 'bn' ? item.nameBn : item.nameEn,
  }));
  // The selects mount again when the list comes: the default value is then an option.
  const key = states === undefined ? 'wait' : ready ? 'ready' : 'failed';
  return (
    <FieldGrid>
      <FieldGridItem span={3}>
        <Notice tone="warning">{t(lang, 'profile.notice.stateWarning')}</Notice>
      </FieldGridItem>
      {states === 'failed' ? (
        <FieldGridItem span={3}>
          <Notice tone="danger" announce>
            {t(lang, 'profile.mastersFailed')}
          </Notice>
        </FieldGridItem>
      ) : null}
      <FieldGridItem key={`state-${key}`}>
        <SelectField
          key={`state-${key}`}
          id={STATE_FIELD}
          name={STATE_FIELD}
          lang={lang}
          required
          disabled={!ready}
          label={t(lang, 'profile.field.permanentState')}
          placeholder={t(lang, 'profile.select.state')}
          options={options}
          defaultValue={state}
          error={errorOf(STATE_FIELD)}
          onValueChange={(value) => {
            setState(value);
            onStateChange(value);
          }}
        />
      </FieldGridItem>
      <FieldGridItem key={`confirm-${state}-${key}`}>
        <SelectField
          key={`confirm-${state}-${key}`}
          id={CONFIRM_FIELD}
          name={CONFIRM_FIELD}
          lang={lang}
          required
          disabled={!ready}
          label={t(lang, 'profile.field.confirmState')}
          placeholder={t(lang, 'profile.select.state')}
          options={options}
          defaultValue=""
          error={errorOf(CONFIRM_FIELD)}
        />
      </FieldGridItem>
    </FieldGrid>
  );
}
