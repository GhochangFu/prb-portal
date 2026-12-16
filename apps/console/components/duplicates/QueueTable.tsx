// The list table of the duplicate queue (R1-26): 1 row for each pair, with the time of the
// detection (IST), the 2 candidates (the name and the registration number), the score, the state
// as a word, and the link to the pair page. Each value is a React text child (React escapes it, no
// value is used as HTML); a Bengali name has lang="bn".
import { DataTable } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { formatIst } from '../../lib/audit-view';
import {
  scoreText,
  stateWord,
  type DuplicateQueueAnswer,
  type QueueAccountView,
} from '../../lib/duplicate-view';
import { DUPLICATE_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

function Candidate({ account }: { account: QueueAccountView }): ReactNode {
  const lang = langOf(account.name);
  return (
    <>
      {lang === undefined ? <span>{account.name}</span> : <span lang={lang}>{account.name}</span>}
      <br />
      {account.registrationNo}
    </>
  );
}

export function QueueTable({ items }: { items: DuplicateQueueAnswer['items'] }): ReactElement {
  return (
    <DataTable
      caption={DUPLICATE_TEXT.listCaption}
      columns={[
        { key: 'detected', label: DUPLICATE_TEXT.detected },
        { key: 'candidate1', label: DUPLICATE_TEXT.candidate1 },
        { key: 'candidate2', label: DUPLICATE_TEXT.candidate2 },
        { key: 'score', label: DUPLICATE_TEXT.score },
        { key: 'state', label: DUPLICATE_TEXT.state },
        { key: 'pair', label: DUPLICATE_TEXT.pair },
      ]}
      rows={items.map((item) => {
        const [a, b] = item.accounts;
        return {
          detected: formatIst(item.detectedAt),
          candidate1: <Candidate account={a} />,
          candidate2: <Candidate account={b} />,
          score: scoreText(item.score),
          state: stateWord(item.status),
          pair: (
            <a href={`/duplicates/${item.id}`}>
              {DUPLICATE_TEXT.viewPair(a.registrationNo, b.registrationNo)}
            </a>
          ),
        };
      })}
    />
  );
}
