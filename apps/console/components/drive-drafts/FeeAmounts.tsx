// The fees of a configuration draft (R1-108): the e-Sahaj channel, its charge, and 2 amounts for
// each fee row, in rupees. The rows and their conditions do not change here.
import { ChoiceGroup, TextField } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { fieldLabel, paiseToRupees, type DraftBasic } from '../../lib/draft-view';
import type { DraftFormParts } from './DraftForm';
import { rowLabel } from './rowLabel';

const rupees = (paise: number | null): string => (paise === null ? '' : paiseToRupees(paise));

export function FeeAmounts({
  basic,
  errorOf,
}: Pick<DraftFormParts, 'errorOf'> & { basic: DraftBasic }): ReactElement {
  const amount = (id: string, label: string, paise: number | null): ReactElement => (
    <TextField
      id={id}
      name={id}
      label={label}
      error={errorOf(id)}
      prefix="₹"
      width="sm"
      inputMode="decimal"
      autoComplete="off"
      defaultValue={rupees(paise)}
      required
    />
  );
  return (
    <>
      <input type="hidden" name="rows" value={String(basic.feeRows.length)} />
      <ChoiceGroup
        type="radio"
        name="fees-enabled"
        legend={fieldLabel('fees-enabled')}
        hint={DRAFT_TEXT.esahajHint}
        error={errorOf('fees-enabled')}
        inline
        required
        options={[
          { value: 'true', label: DRAFT_TEXT.yes },
          { value: 'false', label: DRAFT_TEXT.no },
        ]}
        defaultValues={[String(basic.esahaj.enabled)]}
      />
      {amount('fees-chargePaise', fieldLabel('fees-chargePaise'), basic.esahaj.chargePaise)}
      {basic.feeRows.map((row, index) => {
        const at = `fee-${String(index)}`;
        const { applicationFee, processingCharge } = DRAFT_TEXT.feeLabels;
        return (
          <fieldset key={index} className="rb-fieldset draft-row">
            <legend className="rb-legend">{DRAFT_TEXT.feeLegend(index + 1, row.id)}</legend>
            <input type="hidden" name={`${at}-id`} value={row.id} />
            <div className="rb-grid-2">
              {amount(`${at}-applicationFee`, rowLabel(applicationFee), row.applicationFee)}
              {amount(`${at}-processingCharge`, rowLabel(processingCharge), row.processingCharge)}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}
