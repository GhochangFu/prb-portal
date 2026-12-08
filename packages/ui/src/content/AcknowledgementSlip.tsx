'use client';
// The acknowledgement after the fee is paid: the logo, the application number, the Kantha seal,
// the facts and the next stage. Print and Copy need the browser, so this is a client part
// (AcknowledgementSlip README). In print the actions hide (rb-no-print).
import type { ReactElement, ReactNode } from 'react';
import { Icon } from '../primitives/Icon.js';
import { formatDate, formatFileSize } from '../text/format.js';
import { t, type Lang } from '../text/i18n.js';
import { loadSiteSettings } from '../text/site-settings.js';

export interface AcknowledgementSlipProps {
  lang?: Lang;
  applicationNo: string;
  title: string;
  rows: readonly { label: string; value: ReactNode }[];
  submittedOn: Date | string;
  /** The acknowledgement PDF: its link and its size in bytes. */
  pdf: { href: string; size: number };
  /** The next stage: an h2 and one sentence. */
  next?: ReactNode;
}

export function AcknowledgementSlip({
  lang = 'en',
  applicationNo,
  title,
  rows,
  submittedOn,
  pdf,
  next,
}: AcknowledgementSlipProps): ReactElement {
  const settings = loadSiteSettings();
  const copy = (): void => {
    void navigator.clipboard.writeText(applicationNo).catch(() => undefined);
  };
  return (
    <article className="rb-ack">
      <div className="rb-ack-brand">
        <span className="rb-logo-plate">
          <img
            className="rb-logo rb-logo-sm"
            src="/logo/wbprb-logo.png"
            alt=""
            width="43"
            height="40"
          />
        </span>
        <p>
          {t(lang, 'shell.board')}
          <small>{lang === 'bn' ? settings.addressBn : settings.address}</small>
        </p>
      </div>
      <div className="rb-ack-top">
        <div>
          <h1>{title}</h1>
          <p className="rb-ack-number">
            <small>{t(lang, 'ack.number')}</small>
            <span className="rb-id">{applicationNo}</span>
          </p>
        </div>
        <svg
          className="rb-seal"
          viewBox="0 0 120 120"
          role="img"
          aria-label={t(lang, 'ack.sealLabel', { date: formatDate(submittedOn, lang) })}
        >
          <circle className="s-fill" cx="60" cy="60" r="50" />
          <circle className="s-stitch" cx="60" cy="60" r="56" />
          <circle className="s-ring" cx="60" cy="60" r="44" />
          <text className="s-text" x="60" y="58" textAnchor="middle">
            {t(lang, 'ack.submitted')}
          </text>
          <text className="s-date" x="60" y="76" textAnchor="middle">
            {formatDate(submittedOn, lang, 'short')}
          </text>
        </svg>
      </div>
      <dl>
        {rows.map((row) => [
          <dt key={`t-${row.label}`}>{row.label}</dt>,
          <dd key={`d-${row.label}`}>{row.value}</dd>,
        ])}
      </dl>
      {next === undefined ? null : <section className="rb-ack-next">{next}</section>}
      <div className="rb-actions rb-no-print">
        <a className="rb-btn rb-btn-primary" href={pdf.href}>
          <Icon name="download" />
          {t(lang, 'ack.download', { size: formatFileSize(pdf.size, lang) })}
        </a>
        <button
          type="button"
          className="rb-btn rb-btn-secondary"
          onClick={() => {
            window.print();
          }}
        >
          <Icon name="printer" />
          {t(lang, 'ack.print')}
        </button>
        <button type="button" className="rb-btn rb-btn-tertiary" onClick={copy}>
          {t(lang, 'ack.copy')}
        </button>
      </div>
    </article>
  );
}
