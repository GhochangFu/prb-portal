// 1 hold of a drive (R1-68): the time and the reason of the hold, the held application and the
// valid application side by side (the number, the name, the registration number, the submit time
// in IST), and the decision. The form of the decision shows only for an open hold with no decision;
// a decided or lifted hold shows its decision and no form. Each value is a React text child; a
// Bengali text has lang="bn".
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

function Rows({ rows }: { rows: readonly { label: string; value: ReactNode }[] }): ReactElement {
  return (
    <dl>
      {rows.map((row) => (
        <div key={row.label} className="rb-review-row">
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="rb-review" aria-labelledby={id}>
      <div className="rb-review-head">
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Party({ id, title, party }: { id: string; title: string; party: HoldPartyView }) {
  return (
    <Section id={id} title={title}>
      <Rows
        rows={[
          { label: HOLD_TEXT.applicationNo, value: party.applicationNo },
          { label: HOLD_TEXT.name, value: <DataText text={party.name} /> },
          { label: HOLD_TEXT.registrationNo, value: party.registrationNo },
          { label: HOLD_TEXT.submittedAt, value: formatIst(party.submittedAt) },
        ]}
      />
    </Section>
  );
}

function Decision({ decision }: { decision: NonNullable<HoldAnswer['decision']> }): ReactElement {
  return (
    <Section id="decision-heading" title={HOLD_TEXT.decisionHeading}>
      <Rows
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
    </Section>
  );
}

export function HoldDetail({ hold, form }: { hold: HoldAnswer; form: ReactNode }): ReactElement {
  const open = hold.status === 'open' && hold.decision === null;
  return (
    <>
      <div className="rb-review">
        <Rows
          rows={[
            { label: HOLD_TEXT.heldAt, value: formatIst(hold.heldAt) },
            { label: HOLD_TEXT.trigger, value: triggerWordOf(hold.trigger) },
          ]}
        />
      </div>
      <Party id="held-heading" title={HOLD_TEXT.heldApplication} party={hold.held} />
      <Party id="valid-heading" title={HOLD_TEXT.validApplication} party={hold.valid} />
      {hold.decision === null ? null : <Decision decision={hold.decision} />}
      {open ? form : null}
    </>
  );
}
