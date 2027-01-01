// 1 hold of a drive (R1-68): the time and the reason of the hold, the held application and the
// valid application side by side (the number, the name, the registration number, the submit time
// in IST), and the decision. The form of the decision shows only for an open hold with no decision;
// a decided or lifted hold shows its decision and no form. Each value is a React text child; a
// Bengali text has lang="bn".
import { DetailCard, DetailGrid } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { formatIst } from '../../lib/audit-view';
import {
  decisionWordOf,
  triggerWordOf,
  type HoldAnswer,
  type HoldPartyView,
} from '../../lib/hold-view';
import { HOLD_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

/** A text of data: lang="bn" for a Bengali text. */
function DataText({ text }: { text: string }): ReactNode {
  const lang = langOf(text);
  return lang === undefined ? text : <span lang={lang}>{text}</span>;
}

function Party({ id, title, party }: { id: string; title: string; party: HoldPartyView }) {
  return (
    <DetailCard
      id={id}
      title={title}
      rows={[
        { label: HOLD_TEXT.applicationNo, value: party.applicationNo },
        { label: HOLD_TEXT.name, value: <DataText text={party.name} /> },
        { label: HOLD_TEXT.registrationNo, value: party.registrationNo },
        { label: HOLD_TEXT.submittedAt, value: formatIst(party.submittedAt) },
      ]}
    />
  );
}

function Decision({ decision }: { decision: NonNullable<HoldAnswer['decision']> }): ReactElement {
  return (
    <DetailCard
      id="decision"
      title={HOLD_TEXT.decisionHeading}
      rows={[
        { label: HOLD_TEXT.decision, value: decisionWordOf(decision.decision) },
        {
          label: HOLD_TEXT.decidedBy,
          value:
            decision.decidedBy === null ? (
              HOLD_TEXT.notGiven
            ) : (
              <DataText text={decision.decidedBy.name} />
            ),
        },
        { label: HOLD_TEXT.decidedAt, value: formatIst(decision.decidedAt) },
        {
          label: HOLD_TEXT.reason,
          value:
            decision.reason === null ? HOLD_TEXT.notGiven : <DataText text={decision.reason} />,
        },
      ]}
    />
  );
}

export function HoldDetail({ hold, form }: { hold: HoldAnswer; form: ReactNode }): ReactElement {
  const open = hold.status === 'open' && hold.decision === null;
  return (
    <>
      <DetailCard
        rows={[
          { label: HOLD_TEXT.heldAt, value: formatIst(hold.heldAt) },
          { label: HOLD_TEXT.trigger, value: triggerWordOf(hold.trigger) },
        ]}
      />
      <DetailGrid>
        <Party id="held" title={HOLD_TEXT.heldApplication} party={hold.held} />
        <Party id="valid" title={HOLD_TEXT.validApplication} party={hold.valid} />
      </DetailGrid>
      {hold.decision === null ? null : <Decision decision={hold.decision} />}
      {open ? form : null}
    </>
  );
}
