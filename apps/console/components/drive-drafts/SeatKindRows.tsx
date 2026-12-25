// The kinds of the horizontal seats of a draft (R1-108, owner answer Q7): 1 fieldset for each kind,
// in the pattern of PostRows. Each button also saves the typed values of the whole page. "Save" is
// the first submit button of the form, because the Enter key uses the first one. The text of a
// removal says first how many seats go.
import { Button, TextField } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { KIND_ROWS_MAX, kindName, seatsOfKind, type DraftSeatMatrix } from '../../lib/seat-form';
import type { DraftFormParts } from './DraftForm';
import { rowLabel } from './rowLabel';
import { SectionError } from './SeatPostCells';

const EMPTY = { code: '', nameEn: '', nameBn: '' };

export function SeatKindRows({
  matrix,
  rows,
  errorOf,
  submitted,
}: DraftFormParts & {
  matrix: DraftSeatMatrix;
  /** The number of rows. The rows after the stored kinds are empty. */
  rows: number;
}): ReactElement {
  const stored = matrix.kinds.length;
  const kinds = Array.from({ length: Math.max(rows, stored) }, (_, k) => matrix.kinds[k] ?? EMPTY);
  return (
    <div className="draft-seat-kinds">
      <h3 id="seat-kinds" tabIndex={-1}>
        {DRAFT_TEXT.kindsHeading}
      </h3>
      <p>{DRAFT_TEXT.kindsHelp}</p>
      <SectionError field="seat-kinds" errorOf={errorOf} />
      <input type="hidden" name="kinds" value={String(kinds.length)} />
      {kinds.length === 0 ? <p>{DRAFT_TEXT.noKinds}</p> : null}
      {kinds.map((kind, k) => {
        const field = (name: 'code' | 'nameEn' | 'nameBn') => {
          const id = `seat-kind-${String(k)}-${name}`;
          return {
            id,
            name: id,
            label: rowLabel(DRAFT_TEXT.kindLabels[name]),
            error: errorOf(id),
            autoComplete: 'off',
            defaultValue: kind[name],
            // An empty new row is not sent.
            required: k < stored,
          };
        };
        return (
          <fieldset key={k} className="rb-fieldset draft-row">
            <legend className="rb-legend">{DRAFT_TEXT.kindLegend(k + 1)}</legend>
            <div className="rb-grid-2">
              <TextField {...field('code')} spellCheck={false} />
              <TextField {...field('nameEn')} />
              <TextField {...field('nameBn')} inputLang="bn" />
            </div>
          </fieldset>
        );
      })}
      <div className="rb-actions">
        <Button type="submit" variant="primary" name="step" value="save" inactive={submitted}>
          {DRAFT_TEXT.saveSeatMatrix}
        </Button>
        {kinds.length >= KIND_ROWS_MAX ? null : (
          <Button
            type="submit"
            variant="secondary"
            name="step"
            value="add-kind"
            inactive={submitted}
          >
            {DRAFT_TEXT.addKind}
          </Button>
        )}
      </div>
      {stored === 0 ? null : (
        <div className="draft-remove">
          <p className="rb-hint">{DRAFT_TEXT.kindStepsHelp}</p>
          <ul className="draft-seat-removals">
            {matrix.kinds.map((kind, k) => {
              const name = kindName(kind, k);
              const text = `seat-kind-${String(k)}-removal`;
              return (
                <li key={k}>
                  <span id={text}>{DRAFT_TEXT.removeKindSeats(name, seatsOfKind(matrix, k))}</span>
                  <Button
                    type="submit"
                    variant="tertiary"
                    size="sm"
                    name="step"
                    value={`remove-kind-${String(k)}`}
                    describedBy={text}
                    inactive={submitted}
                  >
                    {DRAFT_TEXT.removeKind(name)}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
