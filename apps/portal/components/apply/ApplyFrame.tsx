// The frame of the application page in layout A (R1-59, revamp §6.2): the breadcrumb, the title
// line (the drive name as the only h1 and the application strip), the horizontal stepper, and the
// main grid with the current step first and the side column (Eligibility check and Help) second.
import type { DraftView } from '@prb/application/form';
import {
  ApplicationStrip,
  HorizontalStepper,
  PORTAL_ROUTES,
  SideColumn,
  WorkspaceLayout,
  languageHref,
  t,
  type EligibilityRow,
  type Lang,
} from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { DriveName } from '../drives/DriveName';
import { ruleText } from '../home/texts';
import { helpLinksOf, stepperStepsOf, stripOfView, type StripValues } from './steps';

export { currentSectionOf } from './steps';

/** The breadcrumb and the title line: the only h1 and, with `strip`, the application strip. */
export function ApplyHead({
  lang,
  name,
  strip,
}: {
  lang: Lang;
  name: string;
  strip?: StripValues | undefined;
}): ReactElement {
  return (
    <>
      <nav aria-label={t(lang, 'frame.breadcrumb')}>
        <ol className="rb-breadcrumb rb-compact">
          <li>
            <a href={languageHref(PORTAL_ROUTES.adverts, lang)}>{t(lang, 'nav.adverts')}</a>
          </li>
          <li aria-current="page">
            <DriveName name={name} />
          </li>
        </ol>
      </nav>
      <div className="rb-la-title">
        <h1>
          <DriveName name={name} />
        </h1>
        {strip === undefined ? null : (
          <ApplicationStrip
            lang={lang}
            advtNo={strip.advtNo}
            category={strip.category}
            feePaise={strip.feePaise}
            lastDate={strip.lastDate}
          />
        )}
      </div>
    </>
  );
}

export interface ApplyFrameProps {
  lang: Lang;
  view: DraftView;
  current: string;
  /** The rows of the Eligibility check card; [] gives no card. */
  eligibility: readonly EligibilityRow[];
  /** The step IDs of the guide "How to apply" of the drive (R1-150); null: the drive has no guide. */
  guideSteps?: readonly string[] | null | undefined;
  /** The place for the step of the guide, when it is not `current`. */
  guidePlace?: string | undefined;
  children?: ReactNode;
}

export function ApplyFrame({
  lang,
  view,
  current,
  eligibility,
  guideSteps,
  guidePlace = current,
  children,
}: ApplyFrameProps): ReactElement {
  return (
    <>
      <ApplyHead lang={lang} name={view.names[lang]} strip={stripOfView(view, lang)} />
      <HorizontalStepper lang={lang} steps={stepperStepsOf(view, current, lang)} />
      <WorkspaceLayout
        side={
          <SideColumn
            lang={lang}
            eligibility={eligibility.map((row) => ({
              ...row,
              value: ruleText(row.value),
            }))}
            help={helpLinksOf(
              lang,
              guideSteps == null
                ? undefined
                : { driveCode: view.driveCode, steps: guideSteps, place: guidePlace },
            )}
          />
        }
      >
        {children}
      </WorkspaceLayout>
    </>
  );
}
