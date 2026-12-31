// The step card of layout A (R1-58, revamp §6.2 item 4): the head (step title, "Step n of N" and
// "Draft saved at 2:54 pm" at the right), the body, and the foot (primary "Save and continue",
// secondary "Save draft" when the host can save a draft, "Fields marked * are required" at the
// right). The saved text is the only live region of the card (defect W4): it is always in the DOM,
// empty when there is no draft time. The host puts the card inside its `form`.
import type { ReactElement, ReactNode } from 'react';
import { Button } from '../primitives/Button.js';
import { formatNumber, formatTime } from '../text/format.js';
import { type Lang, t } from '../text/i18n.js';

export interface StepCardProps {
  lang: Lang;
  /** The id of the card; the title has the id `${id}-title`. */
  id: string;
  title: string;
  step: number;
  total: number;
  draftSavedAt?: Date | string | undefined;
  /** Default: t(lang, 'apply.saveContinue'). */
  primaryLabel?: string | undefined;
  busy?: boolean | undefined;
  /** With it, the foot has the secondary button "Save draft". */
  onSaveDraft?: (() => void) | undefined;
  /** false: no foot. The host has its own submit button in the body (the preview, R1-160). */
  foot?: boolean | undefined;
  children: ReactNode;
}

/** Throws RangeError('step must be 1 to total') when step or total is not an integer >= 1, or step > total. */
export function StepCard(props: StepCardProps): ReactElement {
  const { lang, id, title, step, total, draftSavedAt, busy = false, onSaveDraft, children } = props;
  if (
    !Number.isInteger(step) ||
    !Number.isInteger(total) ||
    step < 1 ||
    total < 1 ||
    step > total
  ) {
    throw new RangeError('step must be 1 to total');
  }
  const titleId = `${id}-title`;
  const saved =
    draftSavedAt === undefined
      ? ''
      : t(lang, 'apply.savedAt', { time: formatTime(draftSavedAt, lang) });
  return (
    <section className="rb-stepcard rb-compact" id={id} aria-labelledby={titleId}>
      <div className="rb-stepcard-head">
        <h2 id={titleId}>{title}</h2>
        <p className="rb-stepcard-step">
          {t(lang, 'frame.stepOf', {
            n: formatNumber(step, lang),
            total: formatNumber(total, lang),
          })}
        </p>
        <p className="rb-stepcard-saved" role="status">
          {saved}
        </p>
      </div>
      <div className="rb-stepcard-body">{children}</div>
      {props.foot === false ? null : (
        <div className="rb-stepcard-foot">
          <div className="rb-stepcard-actions">
            <Button variant="primary" type="submit" busy={busy}>
              {props.primaryLabel ?? t(lang, 'apply.saveContinue')}
            </Button>
            {onSaveDraft === undefined ? null : (
              <Button variant="secondary" onClick={onSaveDraft}>
                {t(lang, 'apply.saveDraft')}
              </Button>
            )}
          </div>
          <p className="rb-stepcard-note">{t(lang, 'field.requiredNote')}</p>
        </div>
      )}
    </section>
  );
}
