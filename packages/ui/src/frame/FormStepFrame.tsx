// The frame of the application form (ux §5.2, `formFrame` of docs/ux/mockups/build.mjs): the
// breadcrumb, the title, the 5 steps on the left, the step in the middle, the summary and help on
// the right. On a phone the CSS hides the steps and shows one progress line with a native
// `progress` element (no inline style: the Content-Security-Policy of the apps forbids it).
// After the submission the application is locked (owner decision 3): no link back, no withdraw.
import type { ReactElement, ReactNode } from 'react';
import { Icon } from '../primitives/Icon.js';
import { Identifier } from '../primitives/Identifier.js';
import { formatDateTime, formatMoney, formatNumber } from '../text/format.js';
import { t } from '../text/i18n.js';
import type { Lang } from '../text/i18n.js';
import { languageHref } from '../text/paths.js';
import type { SiteSettings } from '../text/site-settings.js';

/** The keys of the 5 step names, in the order of the 5 tabs of the legacy form (ux §5.3). */
export const FORM_STEP_KEYS = [
  'frame.step1',
  'frame.step2',
  'frame.step3',
  'frame.step4',
  'frame.step5',
] as const;

const TOTAL = FORM_STEP_KEYS.length;

/** The default link of "Help and contact" (the route of the help page, ux §7). */
const DEFAULT_HELP_HREF = '/help';

export interface FormStepSummary {
  post: string;
  advtNo: string;
  category: string;
  fee: number;
  lastDate: Date;
}

export interface FormStepBreadcrumbItem {
  label: string;
  href?: string;
}

export interface FormStepFrameProps {
  lang: Lang;
  /** The current step, 1 to 5. */
  current: number;
  /** true after the submission. Only on step 5. */
  locked?: boolean;
  /** The state text of the current step. Empty or not given: "In progress". */
  currentState?: string;
  /** The 5 links of the steps. Only the done steps of an open application use them. */
  stepHrefs: readonly string[];
  title: string;
  /** The last item is the current page. */
  breadcrumb: readonly FormStepBreadcrumbItem[];
  applicationNo?: string;
  summary: FormStepSummary;
  help?: string;
  /** The link of "Help and contact", default `/help`, in the language of the page. */
  helpHref?: string;
  settings: SiteSettings;
  children?: ReactNode;
}

type StepState = 'done' | 'current' | 'upcoming';

function stateOf(k: number, current: number): StepState {
  if (k < current) return 'done';
  return k === current ? 'current' : 'upcoming';
}

export function FormStepFrame({
  lang,
  current,
  locked = false,
  currentState,
  stepHrefs,
  title,
  breadcrumb,
  applicationNo,
  summary,
  help,
  helpHref = DEFAULT_HELP_HREF,
  settings,
  children,
}: FormStepFrameProps): ReactElement {
  if (!Number.isInteger(current) || current < 1 || current > TOTAL) {
    throw new RangeError('current step must be 1 to 5');
  }
  if (locked && current !== TOTAL) {
    throw new RangeError('a locked application is on step 5');
  }

  const total = formatNumber(TOTAL, lang);
  const n = formatNumber(current, lang);
  const stepName = (k: number): string => t(lang, FORM_STEP_KEYS[k - 1] ?? 'frame.step1');
  const stepOf = t(lang, 'frame.stepOf', { n, total });
  const next =
    current < TOTAL
      ? t(lang, 'frame.next', { step: stepName(current + 1) })
      : t(lang, 'frame.lastStep');
  const helpParts = [
    help ?? '',
    settings.helpline === '' ? '' : t(lang, 'frame.helpline', { number: settings.helpline }),
  ].filter((part) => part !== '');
  const lastCrumb = breadcrumb.length - 1;

  return (
    <>
      <nav aria-label={t(lang, 'frame.breadcrumb')}>
        <ol className="rb-breadcrumb">
          {breadcrumb.map((item, i) =>
            i === lastCrumb ? (
              <li key={i} aria-current="page">
                {item.label}
              </li>
            ) : (
              <li key={i}>
                {item.href === undefined ? item.label : <a href={item.href}>{item.label}</a>}
              </li>
            ),
          )}
        </ol>
      </nav>
      <div className="rb-apphead">
        <h1>{title}</h1>
        {applicationNo === undefined ? null : (
          <p className="rb-pagehead-meta">
            {t(lang, 'frame.applicationNo')} <Identifier>{applicationNo}</Identifier>
          </p>
        )}
      </div>
      <div className="rb-app">
        <nav className="rb-vsteps-wrap rb-sr-narrow" aria-label={t(lang, 'frame.stepsLabel')}>
          <ol className="rb-vsteps">
            {FORM_STEP_KEYS.map((key, i) => {
              const k = i + 1;
              const state = stateOf(k, current);
              const name = t(lang, key);
              if (state === 'done') {
                return (
                  <li key={key} data-state="done">
                    <span className="rb-vstep-mark" aria-hidden="true">
                      <Icon name={locked ? 'lock' : 'check'} />
                    </span>
                    <span className="rb-vstep-text">
                      {locked ? name : <a href={stepHrefs[i]}>{name}</a>}
                      <span className="rb-vstep-state">
                        {t(lang, locked ? 'frame.submitted' : 'frame.completed')}
                      </span>
                    </span>
                  </li>
                );
              }
              const stateText =
                state === 'current'
                  ? currentState === undefined || currentState === ''
                    ? t(lang, 'frame.inProgress')
                    : currentState
                  : t(lang, 'frame.notStarted');
              return (
                <li
                  key={key}
                  data-state={state}
                  aria-current={state === 'current' ? 'step' : undefined}
                >
                  <span className="rb-vstep-mark" aria-hidden="true">
                    {formatNumber(k, lang)}
                  </span>
                  <span className="rb-vstep-text">
                    {name}
                    <span className="rb-vstep-state">{stateText}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="rb-app-main">
          <div className="rb-mstep">
            <p>
              <strong>{t(lang, 'frame.progress', { n, total, step: stepName(current) })}</strong>
              <span>{next}</span>
            </p>
            <progress max={TOTAL} value={current} aria-label={stepOf}>
              {stepOf}
            </progress>
          </div>
          {children}
        </div>
        <aside className="rb-aside" aria-label={t(lang, 'frame.summaryTitle')}>
          <section className="rb-panel rb-panel-tight" aria-labelledby="rb-frame-summary">
            <h2 id="rb-frame-summary" className="rb-aside-title">
              {t(lang, 'frame.summaryTitle')}
            </h2>
            <dl className="rb-kv">
              <div>
                <dt>{t(lang, 'frame.post')}</dt>
                <dd>{summary.post}</dd>
              </div>
              <div>
                <dt>{t(lang, 'frame.advtNo')}</dt>
                <dd className="rb-nowrap">{summary.advtNo}</dd>
              </div>
              <div>
                <dt>{t(lang, 'frame.category')}</dt>
                <dd>{summary.category}</dd>
              </div>
              <div>
                <dt>{t(lang, 'frame.fee')}</dt>
                <dd>{formatMoney(summary.fee, lang)}</dd>
              </div>
            </dl>
            <p className="rb-deadline">
              <Icon name="clock" />
              {t(lang, 'frame.lastDate', { date: formatDateTime(summary.lastDate, lang) })}
            </p>
          </section>
          <section className="rb-panel rb-panel-tight" aria-labelledby="rb-frame-help">
            <h2 id="rb-frame-help" className="rb-aside-title">
              {t(lang, 'frame.helpTitle')}
            </h2>
            {helpParts.length === 0 ? null : <p className="rb-small">{helpParts.join(' ')}</p>}
            <p className="rb-small">
              <a href={languageHref(helpHref, lang)}>{t(lang, 'frame.helpLink')}</a>
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}
