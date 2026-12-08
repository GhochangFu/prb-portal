// One part of the application form on a panel: a head, a body and a foot (ux §5.2, design system
// FormSection). The title has no step number: the stepper says which step this is.
import { useId, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';

interface FormSectionBase {
  title: string;
  lang?: Lang | undefined;
  id?: string | undefined;
  /** One line on what this part needs. */
  lead?: string | undefined;
  /** "Draft saved at 5:42 pm": the one place of the save feedback. */
  status?: string | undefined;
  /** The text of the one primary button (a submit button). No text: no button. */
  primaryLabel?: string | undefined;
  children?: ReactNode | undefined;
}

/** The back link needs its text ("Back to personal details"): the 2 props come together. */
export type FormSectionProps = FormSectionBase &
  ({ backHref?: undefined; backLabel?: undefined } | { backHref: string; backLabel: string });

export function FormSection(props: FormSectionProps): ReactElement {
  const { title, lang = 'en', id, lead, status, backHref, backLabel, primaryLabel } = props;
  const generated = useId();
  const headingId = `${id ?? generated}-title`;
  const hasFoot = backHref !== undefined || primaryLabel !== undefined;
  return (
    <section className="rb-panel" id={id} aria-labelledby={headingId}>
      <div className="rb-panel-head rb-panel-head-row">
        <div>
          <h2 id={headingId}>{title}</h2>
          {lead === undefined ? null : <p>{lead}</p>}
        </div>
        {status === undefined ? null : (
          <p className="rb-saved" role="status">
            <Icon name="check" />
            {status}
          </p>
        )}
      </div>
      <hr className="rb-stitch" />
      <div className="rb-panel-body">
        <p className="rb-small rb-muted rb-req-note">{t(lang, 'field.requiredNote')}</p>
        {props.children}
      </div>
      {hasFoot ? (
        <div className="rb-panel-foot">
          {backHref === undefined ? null : (
            <a className="rb-btn rb-btn-tertiary rb-back" href={backHref}>
              {backLabel}
            </a>
          )}
          {primaryLabel === undefined ? null : (
            <button type="submit" className="rb-btn rb-btn-primary">
              {primaryLabel}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
