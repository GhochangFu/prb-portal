// The parts of a configuration draft that the console cannot change (R1-108, decision P10), with no
// control: the age bands, the eligibility rules, the form, the documents, the declarations and the
// seat matrix. The values come from the stored tree, also when the draft has errors.
import { ConsoleTable, type DataTableColumn, DetailCard } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftOtherParts } from '../../lib/draft-view';
import { SeatMatrixTable } from '../drives/SeatMatrixTable';
import { LangText } from '../drives/VersionTable';

const ID: DataTableColumn = { key: 'id', label: DRAFT_TEXT.idColumn };
const CONDITION: DataTableColumn = { key: 'condition', label: DRAFT_TEXT.condition };
const LABELS: readonly DataTableColumn[] = [
  { key: 'en', label: DRAFT_TEXT.englishText },
  { key: 'bn', label: DRAFT_TEXT.bengaliText },
];

const yesNo = (value: boolean): string => (value ? DRAFT_TEXT.yes : DRAFT_TEXT.no);
const age = (years: number | null): string => (years === null ? DRAFT_TEXT.none : String(years));
const labels = (names: { en: string; bn: string }): Record<string, ReactNode> => ({
  en: <LangText text={names.en} />,
  bn: <LangText text={names.bn} />,
});

// The region of the table has the title as its name, so the part has no landmark of its own.
function Part({
  title,
  none,
  columns,
  rows,
}: {
  title: string;
  /** The text of a part with no row. */
  none: string;
  columns: readonly DataTableColumn[];
  rows: readonly Readonly<Record<string, ReactNode>>[];
}): ReactElement {
  return (
    <DetailCard title={title}>
      {rows.length === 0 ? (
        <p>{none}</p>
      ) : (
        <ConsoleTable caption={title} columns={columns} rows={rows} captionHidden />
      )}
    </DetailCard>
  );
}

export function OtherParts({ parts }: { parts: DraftOtherParts }): ReactElement {
  return (
    <>
      <Part
        title={DRAFT_TEXT.ageBands}
        none={DRAFT_TEXT.noAgeBands}
        columns={[
          ID,
          { key: 'min', label: DRAFT_TEXT.minAge, numeric: true },
          { key: 'max', label: DRAFT_TEXT.maxAge, numeric: true },
          CONDITION,
        ]}
        rows={parts.ageBands.map((band) => ({
          id: band.id,
          min: age(band.minYears),
          max: age(band.maxYears),
          condition: yesNo(band.hasCondition),
        }))}
      />
      <Part
        title={DRAFT_TEXT.eligibilityRules}
        none={DRAFT_TEXT.noEligibilityRules}
        columns={[ID, CONDITION]}
        rows={parts.eligibilityRules.map((rule) => ({
          id: rule.id,
          condition: yesNo(rule.hasCondition),
        }))}
      />
      <Part
        title={DRAFT_TEXT.sections}
        none={DRAFT_TEXT.noSections}
        columns={[ID, ...LABELS]}
        rows={parts.sections.map((section) => ({ id: section.id, ...labels(section.title) }))}
      />
      <Part
        title={DRAFT_TEXT.fields}
        none={DRAFT_TEXT.noFields}
        columns={[
          ID,
          ...LABELS,
          { key: 'section', label: DRAFT_TEXT.sectionColumn },
          { key: 'type', label: DRAFT_TEXT.typeColumn },
          { key: 'required', label: DRAFT_TEXT.requiredColumn },
          { key: 'notFuture', label: DRAFT_TEXT.notFutureColumn },
        ]}
        rows={parts.fields.map((field) => ({
          id: field.id,
          ...labels(field.label),
          section: field.section,
          type: field.type,
          required: yesNo(field.required),
          notFuture: yesNo(field.notFuture === true),
        }))}
      />
      <Part
        title={DRAFT_TEXT.documents}
        none={DRAFT_TEXT.noDocuments}
        columns={[
          ID,
          ...LABELS,
          { key: 'caption', label: DRAFT_TEXT.captionColumn },
          { key: 'details', label: DRAFT_TEXT.detailsColumn },
        ]}
        rows={parts.documents.map(({ id, label, caption, note, details }) => ({
          id,
          ...labels(label),
          caption:
            caption === undefined && note === undefined ? (
              DRAFT_TEXT.none
            ) : (
              <>
                {[caption, note].map((text, index) =>
                  text === undefined ? null : (
                    <div key={index}>
                      {text.en} <LangText text={text.bn} />
                    </div>
                  ),
                )}
              </>
            ),
          details: details === undefined ? DRAFT_TEXT.none : details.join(', '),
        }))}
      />
      <Part
        title={DRAFT_TEXT.declarations}
        none={DRAFT_TEXT.noDeclarations}
        columns={[ID, ...LABELS]}
        rows={parts.declarations.map((item) => ({ id: item.id, ...labels(item) }))}
      />
      {parts.seatMatrix === null ? (
        <DetailCard headingId="seat-matrix-heading" title={DRAFT_TEXT.seatMatrix}>
          <p>
            {parts.seatMatrixState === 'none'
              ? DRAFT_TEXT.noSeatMatrix
              : DRAFT_TEXT.seatMatrixHidden}
          </p>
        </DetailCard>
      ) : (
        <SeatMatrixTable seatMatrix={parts.seatMatrix} />
      )}
    </>
  );
}
