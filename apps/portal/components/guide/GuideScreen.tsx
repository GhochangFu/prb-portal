// The guide "How to apply" of 1 drive (R1-144): the banner, the notes, the list of the steps and each
// screen. The HTML of the server has all the pictures, marks and texts: the script of the page adds
// only the animation.
import type { PublicAdvertisement } from '@prb/eligibility';
import {
  Button,
  formatDate,
  formatNumber,
  type Lang,
  languageHref,
  Notice,
  PORTAL_ROUTES,
  t,
} from '@prb/ui';
import type { ReactElement } from 'react';
import { advertHref } from '../../lib/drive-paths';
import type { Guide } from '../../lib/guide-format';
import { stepAnchor } from '../../lib/guide-step';
import {
  hasEnglishParts,
  isOtherVersion,
  viewRules,
  type ViewStep,
  viewSteps,
} from '../../lib/guide-view';
import { keepTogether } from '../home/texts';
import { GuidePlayer } from './GuidePlayer';
import { GuideText } from './GuideText';
import { RecruitmentRules } from './RecruitmentRules';
import { StepPlayer } from './StepPlayer';

interface GuideScreenProps {
  lang: Lang;
  advertisement: PublicAdvertisement;
  guide: Guide;
}

function Banner({ lang, advertisement }: Omit<GuideScreenProps, 'guide'>): ReactElement {
  const name = advertisement.names[lang];
  const advert = advertHref(advertisement.driveCode, lang);
  return (
    <div className="rb-home-hero">
      <div className="rb-home-in">
        <div>
          <nav aria-label={t(lang, 'frame.breadcrumb')}>
            <ol className="rb-breadcrumb rb-compact">
              <li>
                <a href={languageHref(PORTAL_ROUTES.home, lang)}>{t(lang, 'nav.home')}</a>
              </li>
              <li>
                <a href={advert}>{name}</a>
              </li>
              <li aria-current="page">{t(lang, 'guide.title')}</li>
            </ol>
          </nav>
          <h1>{keepTogether(t(lang, 'guide.for', { name }))}</h1>
          <p className="rb-ad-state">{t(lang, 'guide.lead')}</p>
          <div className="rb-home-hero-actions">
            <Button variant="secondary" href={advert}>
              {t(lang, 'guide.toAdvert')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Contents({ lang, steps }: { lang: Lang; steps: readonly ViewStep[] }): ReactElement {
  return (
    <nav className="rb-la-card rb-guide-toc" aria-labelledby="guide-steps">
      <h2 id="guide-steps">{t(lang, 'guide.steps')}</h2>
      <ol>
        {steps.map(({ id, title }, index) => (
          <li key={id}>
            <a href={`#${stepAnchor(id)}`}>
              <span className="rb-guide-no" aria-hidden="true">
                {formatNumber(index + 1, lang)}
              </span>
              <span>
                <GuideText value={title} />
              </span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function GuideScreen({ lang, advertisement, guide }: GuideScreenProps): ReactElement {
  const steps = viewSteps(guide, lang);
  const rules = viewRules(guide, advertisement.configVersion, lang);
  const total = formatNumber(steps.length, lang);
  return (
    <div className="rb-home rb-ad rb-guide">
      <Banner lang={lang} advertisement={advertisement} />
      <div className="rb-home-in rb-guide-main">
        {isOtherVersion(guide, advertisement.configVersion) ? (
          <Notice tone="warning">
            <p>{t(lang, 'guide.old')}</p>
            <p>
              <a href={advertHref(advertisement.driveCode, lang)}>{t(lang, 'guide.toAdvert')}</a>
            </p>
          </Notice>
        ) : null}
        {hasEnglishParts(steps) ? <Notice tone="info">{t(lang, 'text.onlyEnglish')}</Notice> : null}
        <Notice tone="info">{t(lang, 'guide.invented')}</Notice>
        {rules === null ? null : <RecruitmentRules lang={lang} rules={rules} />}
        <Contents lang={lang} steps={steps} />
        <GuidePlayer>
          {steps.map((step, index) => (
            <section
              className="rb-la-card rb-guide-step"
              key={step.id}
              id={stepAnchor(step.id)}
              aria-labelledby={`${stepAnchor(step.id)}-title`}
            >
              <h2 id={`${stepAnchor(step.id)}-title`}>
                {t(lang, 'guide.step', { n: formatNumber(index + 1, lang), total })}{' '}
                <GuideText value={step.title} />
              </h2>
              <p className="rb-guide-lead">
                <GuideText value={step.lead} />
              </p>
              <StepPlayer lang={lang} step={step} />
            </section>
          ))}
        </GuidePlayer>
        <p className="rb-ad-note">
          {t(lang, 'guide.made', { date: formatDate(guide.madeOn, lang) })}
        </p>
      </div>
    </div>
  );
}
