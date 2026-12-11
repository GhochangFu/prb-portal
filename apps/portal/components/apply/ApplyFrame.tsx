// The frame of the application page (R1-14 planner decision P12, ux §5.2): the breadcrumb, the
// drive name as the only h1, the sections of the configuration on the left, the section in the
// middle and the summary on the right. It uses the CSS classes of FormStepFrame of @prb/ui, whose
// 5 fixed steps do not fit the sections of a drive (owner question OQ4). On a phone the CSS hides
// the list of the sections and shows 1 progress line (a native progress element).
import type { DraftView, SectionState } from '@prb/application/form';
import { PROFILE_FIELDS } from '@prb/eligibility';
import {
  Icon,
  PORTAL_ROUTES,
  formatDateTime,
  formatNumber,
  formatPaise,
  languageHref,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { sectionHref } from '../../lib/drive-paths';
import { displayValue } from './display';

const STATE_KEYS: Readonly<Record<SectionState, MessageKey>> = {
  complete: 'frame.completed',
  incomplete: 'frame.inProgress',
  not_started: 'frame.notStarted',
};

/** The current section: the section of the query, else the first section that is not complete,
 *  else the last section. */
export function currentSectionOf(view: DraftView, sectionParam: string | undefined): string {
  const ids = view.form.sections.map((section) => section.id);
  if (sectionParam !== undefined && ids.includes(sectionParam)) return sectionParam;
  const open = view.sections.find((section) => section.state !== 'complete');
  return open?.id ?? ids[ids.length - 1] ?? '';
}

/** The state of a section of the view. */
export function stateOf(view: DraftView, sectionId: string): SectionState {
  return view.sections.find((section) => section.id === sectionId)?.state ?? 'not_started';
}

export interface ApplyFrameProps {
  lang: Lang;
  view: DraftView;
  current: string;
  children?: ReactNode;
}

export function ApplyFrame({ lang, view, current, children }: ApplyFrameProps): ReactElement {
  const name = view.names[lang];
  const sections = view.form.sections;
  const index = Math.max(
    0,
    sections.findIndex((section) => section.id === current),
  );
  const n = formatNumber(index + 1, lang);
  const total = formatNumber(sections.length, lang);
  const stepOf = t(lang, 'frame.stepOf', { n, total });
  const categoryField = view.form.fields.find((field) => field.id === PROFILE_FIELDS.category);
  const category =
    categoryField === undefined
      ? ''
      : displayValue(categoryField, view.values[PROFILE_FIELDS.category], lang);
  return (
    <>
      <nav aria-label={t(lang, 'frame.breadcrumb')}>
        <ol className="rb-breadcrumb">
          <li>
            <a href={languageHref(PORTAL_ROUTES.adverts, lang)}>{t(lang, 'nav.adverts')}</a>
          </li>
          <li aria-current="page">{name}</li>
        </ol>
      </nav>
      <div className="rb-apphead">
        <h1>{name}</h1>
      </div>
      <div className="rb-app">
        <nav className="rb-vsteps-wrap rb-sr-narrow" aria-label={t(lang, 'apply.steps')}>
          <ol className="rb-vsteps">
            {sections.map((section, i) => {
              const state = stateOf(view, section.id);
              const isCurrent = section.id === current;
              const look = isCurrent ? 'current' : state === 'complete' ? 'done' : 'upcoming';
              const title = section.title[lang];
              return (
                <li
                  key={section.id}
                  data-state={look}
                  aria-current={isCurrent ? 'step' : undefined}
                >
                  <span className="rb-vstep-mark" aria-hidden="true">
                    {look === 'done' ? <Icon name="check" /> : formatNumber(i + 1, lang)}
                  </span>
                  <span className="rb-vstep-text">
                    <span className="rb-vstep-name">
                      {isCurrent ? (
                        title
                      ) : (
                        <a href={sectionHref(view.driveCode, section.id, lang)}>{title}</a>
                      )}
                    </span>
                    <span className="rb-vstep-state">{t(lang, STATE_KEYS[state])}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="rb-app-main">
          <div className="rb-mstep">
            <p>
              <strong>
                {t(lang, 'frame.progress', {
                  n,
                  total,
                  step: sections[index]?.title[lang] ?? '',
                })}
              </strong>
            </p>
            <progress max={sections.length} value={index + 1} aria-label={stepOf}>
              {stepOf}
            </progress>
          </div>
          {children}
        </div>
        <aside className="rb-aside" aria-label={t(lang, 'frame.summaryTitle')}>
          <section className="rb-panel rb-panel-tight" aria-labelledby="rb-apply-summary">
            <h2 id="rb-apply-summary" className="rb-aside-title">
              {t(lang, 'frame.summaryTitle')}
            </h2>
            <dl className="rb-kv">
              <div>
                <dt>{t(lang, 'frame.post')}</dt>
                <dd>{name}</dd>
              </div>
              <div>
                <dt>{t(lang, 'frame.advtNo')}</dt>
                <dd className="rb-nowrap">{view.advertisementNo}</dd>
              </div>
              {category === '' ? null : (
                <div>
                  <dt>{t(lang, 'frame.category')}</dt>
                  <dd>{category}</dd>
                </div>
              )}
              {view.fee === null ? null : (
                <div>
                  <dt>{t(lang, 'frame.fee')}</dt>
                  <dd>{formatPaise(view.fee.onlinePaise, lang)}</dd>
                </div>
              )}
            </dl>
            <p className="rb-deadline">
              <Icon name="clock" />
              {t(lang, 'frame.lastDate', { date: formatDateTime(view.closesAt, lang) })}
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}
