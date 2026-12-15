// The application strip of layout A (R1-58, revamp §6.2 item 2): 1 line under the page title with
// Advt. no. | Category | Fee | Last date. The last date has the warning colours and keeps its
// visible label, so that the colour is not the only sign (ux §10 1.4.1). Each separator is a span
// inside the `dd` with `aria-hidden`, because a `dl` can have no `span` child.
import type { ReactElement, ReactNode } from 'react';
import { Identifier } from '../primitives/Identifier.js';
import { formatDateTime, formatMoney, formatPaise } from '../text/format.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';

export interface ApplicationStripProps {
  lang: Lang;
  advtNo: string;
  /** The category text in the language of the page (the caller gives it). No value: no Category pair. */
  category?: string | undefined;
  /** Rupees. No value: no Fee pair. */
  fee?: number | undefined;
  /** The fee in paise (17050 gives ₹170.50). Used in place of `fee` when both are given. */
  feePaise?: number | undefined;
  lastDate: Date | string;
}

/** A `dl` of up to 4 pairs: Advt. no. | Category | Fee | Last date. A pair with no value does not show. */
export function ApplicationStrip({
  lang,
  advtNo,
  category,
  fee,
  feePaise,
  lastDate,
}: ApplicationStripProps): ReactElement {
  const pairs: readonly { key: MessageKey; value: ReactNode }[] = [
    { key: 'frame.advtNo', value: <Identifier>{advtNo}</Identifier> },
    ...(category === undefined ? [] : [{ key: 'frame.category' as const, value: category }]),
    ...(feePaise !== undefined
      ? [{ key: 'frame.fee' as const, value: formatPaise(feePaise, lang) }]
      : fee === undefined
        ? []
        : [{ key: 'frame.fee' as const, value: formatMoney(fee, lang) }]),
    { key: 'strip.lastDate', value: formatDateTime(lastDate, lang) },
  ];
  const last = pairs.length - 1;
  return (
    <dl className="rb-strip rb-compact">
      {pairs.map(({ key, value }, index) => (
        <div
          key={key}
          className={index === last ? 'rb-strip-item rb-strip-warning' : 'rb-strip-item'}
        >
          <dt>{t(lang, key)}</dt>
          <dd>
            <span className="rb-strip-value">{value}</span>
            {index === last ? null : (
              <span className="rb-strip-sep" aria-hidden="true">
                |
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
