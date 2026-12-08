// The stages of one application, from the submission to the final merit list. The list stops at
// the first failed stage (RecruitmentStages README).
import type { ReactElement } from 'react';
import { Icon } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';
import { StatusBadge, type Status } from './StatusBadge.js';

export type StageState = 'done' | 'current' | 'upcoming' | 'failed';

export interface RecruitmentStage {
  /** Expand an acronym the first time: "Physical Measurement Test (PMT)". */
  title: string;
  state: StageState;
  /** The date and place, or the result. */
  meta?: readonly string[];
  badge?: Status;
}

/** The stages up to and with the first failed stage. */
function visibleStages(stages: readonly RecruitmentStage[]): readonly RecruitmentStage[] {
  const failed = stages.findIndex((stage) => stage.state === 'failed');
  return failed === -1 ? stages : stages.slice(0, failed + 1);
}

export function RecruitmentStages({
  lang = 'en',
  stages,
}: {
  lang?: Lang;
  stages: readonly RecruitmentStage[];
}): ReactElement {
  return (
    <ol className="rb-stages">
      {visibleStages(stages).map((stage) => (
        <li
          key={stage.title}
          className="rb-stage"
          data-state={stage.state}
          aria-current={stage.state === 'current' ? 'step' : undefined}
        >
          <span className="rb-stage-dot" aria-hidden="true">
            {stage.state === 'done' ? <Icon name="check" /> : null}
            {stage.state === 'failed' ? <Icon name="close" /> : null}
          </span>
          <div>
            <p className="rb-stage-title">
              {stage.state === 'done' ? (
                <span className="rb-sr">{`${t(lang, 'stepper.completed')} `}</span>
              ) : null}
              {stage.title}
            </p>
            {stage.meta?.map((line) => (
              <p key={line} className="rb-stage-meta">
                {line}
              </p>
            ))}
          </div>
          {stage.badge === undefined ? null : <StatusBadge status={stage.badge} lang={lang} />}
        </li>
      ))}
    </ol>
  );
}
