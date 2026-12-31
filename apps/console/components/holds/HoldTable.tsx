// The list table of the held applications of a drive (R1-68): 1 row for each open hold, with the
// time of the hold (IST), the held application and the valid application (the number, the name,
// the registration number), and the link to the hold page. Each value is a React text child (React
// escapes it, no value is used as HTML); a Bengali name has lang="bn".
import { ConsoleTable, RowLink } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { formatIst } from '../../lib/audit-view';
import { holdHref, type HoldItemView, type HoldPartyView } from '../../lib/hold-view';
import { HOLD_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

function Party({ party }: { party: HoldPartyView }): ReactNode {
  const lang = langOf(party.name);
  return (
    <>
      {party.applicationNo}
      <br />
      {lang === undefined ? <span>{party.name}</span> : <span lang={lang}>{party.name}</span>}
      <br />
      {party.registrationNo}
    </>
  );
}

export function HoldTable({
  drive,
  items,
}: {
  drive: string;
  items: readonly HoldItemView[];
}): ReactElement {
  return (
    <ConsoleTable
      captionHidden
      caption={HOLD_TEXT.listCaption}
      columns={[
        { key: 'heldAt', label: HOLD_TEXT.heldAt },
        { key: 'held', label: HOLD_TEXT.heldApplication },
        { key: 'valid', label: HOLD_TEXT.validApplication },
        { key: 'hold', label: HOLD_TEXT.hold, action: true },
      ]}
      rows={items.map((item) => ({
        heldAt: formatIst(item.heldAt),
        held: <Party party={item.held} />,
        valid: <Party party={item.valid} />,
        hold: (
          <RowLink
            href={holdHref(drive, item.id)}
            text={HOLD_TEXT.viewLink(item.held.applicationNo)}
            show={HOLD_TEXT.view}
          />
        ),
      }))}
    />
  );
}
