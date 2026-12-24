// The application strip of layout A (R1-58, revamp §6.2 item 2): 1 line under the page title with
// Advt. no. | Category | Fee | Last date. The last date has the warning colours and keeps its
// visible label, so that the colour is not the only sign (ux §10 1.4.1). Each separator is a span
// inside the `dd` with `aria-hidden`, because a `dl` can have no `span` child.
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { Identifier } from '../primitives/Identifier.js';
import { formatDateTime, formatMoney, formatPaise } from '../text/format.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';

export interface ApplicationStripProps {
  lang: Lang;
  advtNo: string;
  /** The category text in the language of the page (the caller gives it). No value: no Category pair. */
  category?: string | undefined;
  /** Rupees. No value: no Fee pair. 0 shows "No fee" (R1-69). */
  fee?: number | undefined;
  /** The fee in paise (17050 gives ₹170.50). Used in place of `fee` when both are given. 0 shows
   *  "No fee" (R1-69). */
  feePaise?: number | undefined;
  lastDate: Date | string;
}

/** `15 January 2027, 11:59 pm`: a line can end only between the date and the time (R1-97). */
function dateParts(text: string): ReactNode {
  return text.split(/(?<=,) /).map((part, index) => (
    <Fragment key={part}>
      {index === 0 ? null : ' '}
      <span className="rb-keep">{part}</span>
    </Fragment>
  ));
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
  // R1-69: a fee of 0 shows the text "No fee", never ₹0.
  const feeValue =
    feePaise !== undefined
      ? feePaise === 0
        ? t(lang, 'frame.noFee')
        : formatPaise(feePaise, lang)
      : fee === undefined
        ? undefined
        : fee === 0
          ? t(lang, 'frame.noFee')
          : formatMoney(fee, lang);
  const pairs: readonly { key: MessageKey; value: ReactNode }[] = [
    { key: 'frame.advtNo', value: <Identifier>{advtNo}</Identifier> },
    ...(category === undefined ? [] : [{ key: 'frame.category' as const, value: category }]),
    ...(feeValue === undefined ? [] : [{ key: 'frame.fee' as const, value: feeValue }]),
    { key: 'strip.lastDate', value: dateParts(formatDateTime(lastDate, lang)) },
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
