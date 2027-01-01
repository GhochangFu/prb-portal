// The results of the search of the sent messages (R1-114). Each value shows as text, never as HTML.
// A message with no text says why: the admin group hides the text while a code can still work.
import { ConsoleTable, EmptyState, Notice, StateBadge } from '@prb/ui';
import type { ReactElement } from 'react';
import { formatIst } from '../../lib/audit-view';
import { MESSAGES_TEXT } from '../../lib/message-text';
import type { MessageAnswerView, MessageItemView } from '../../lib/message-view';
import { wordOf } from '../../lib/messages';
import { messageTone } from '../../lib/state-tone';
import './messages.css';

const COLUMNS = (['queuedAt', 'recipient', 'message', 'delivery', 'template'] as const).map(
  (key) => ({ key, label: MESSAGES_TEXT.columns[key] }),
);

function noTextReason(item: MessageItemView): string {
  if (item.textState !== 'code_live') return MESSAGES_TEXT.notSaved;
  return item.codeEndsAt === null
    ? MESSAGES_TEXT.codeLive
    : MESSAGES_TEXT.codeLiveUntil(formatIst(item.codeEndsAt));
}

function MessageCell({ item }: { item: MessageItemView }): ReactElement {
  return (
    <>
      {item.subject === null ? null : (
        <p className="message-text message-subject">{item.subject}</p>
      )}
      <p className="message-text">
        {item.textState === 'shown' && item.text !== null ? item.text : noTextReason(item)}
      </p>
    </>
  );
}

function Line({ label, value }: { label: string; value: string | null }): ReactElement | null {
  return value === null ? null : (
    <span className="message-line">
      {label} {value}
    </span>
  );
}

function DeliveryCell({ item }: { item: MessageItemView }): ReactElement {
  return (
    <>
      <span className="message-line">
        <StateBadge tone={messageTone(item.status)}>
          {wordOf(MESSAGES_TEXT.status, item.status, MESSAGES_TEXT.other)}
        </StateBadge>
      </span>
      <Line label={MESSAGES_TEXT.errorCode} value={item.errorCode} />
      <Line label={MESSAGES_TEXT.provider} value={item.provider} />
      <Line label={MESSAGES_TEXT.providerMessageId} value={item.providerMessageId} />
    </>
  );
}

export function MessageResults({ answer }: { answer: MessageAnswerView }): ReactElement {
  if (answer.items.length === 0) {
    return answer.applicationFound === false ? (
      <EmptyState title={MESSAGES_TEXT.unknownTitle} body={MESSAGES_TEXT.unknownBody} />
    ) : (
      <EmptyState title={MESSAGES_TEXT.emptyTitle} body={MESSAGES_TEXT.emptyBody} />
    );
  }
  return (
    <>
      {answer.more ? (
        <Notice tone="info" announce>
          {MESSAGES_TEXT.more}
        </Notice>
      ) : null}
      <ConsoleTable
        caption={MESSAGES_TEXT.caption}
        captionHidden
        columns={COLUMNS}
        rows={answer.items.map((item) => ({
          queuedAt: formatIst(item.queuedAt),
          recipient: (
            <>
              <span className="message-line">
                {wordOf(MESSAGES_TEXT.channel, item.channel, MESSAGES_TEXT.other)}
              </span>
              <span className="message-line">{item.recipient}</span>
            </>
          ),
          message: <MessageCell item={item} />,
          delivery: <DeliveryCell item={item} />,
          template: <span className="message-line">{item.templateCode}</span>,
        }))}
      />
    </>
  );
}
