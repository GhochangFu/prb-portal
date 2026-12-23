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
import { ruleText } from '../home/texts';
import { helpLinksOf, stepperStepsOf, stripOfView, type StripValues } from './steps';

export { currentSectionOf } from './steps';

/** The drive name. The text after a slash goes to the next line as 1 part, never the slash alone. */
function DriveName({ name }: { name: string }): ReactElement {
  const at = name.indexOf(' / ');
  if (at === -1) return <>{name}</>;
  return (
    <>
      <span className="rb-namepart">{name.slice(0, at + 2)}</span>{' '}
      <span className="rb-namepart">{name.slice(at + 3)}</span>
    </>
  );
}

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
  children?: ReactNode;
}

export function ApplyFrame({
  lang,
  view,
  current,
  eligibility,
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
            help={helpLinksOf(lang)}
          />
        }
      >
        {children}
      </WorkspaceLayout>
    </>
  );
}
