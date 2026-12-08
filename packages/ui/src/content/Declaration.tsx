// The declaration before the submission: the statements, the place, one checkbox that is not
// ticked, the lock line and the submit button (Declaration README, ux §5.3 step 4). The button is
// never disabled; the server shows an error on the checkbox.
import { useId, type ReactElement, type ReactNode } from 'react';
import { Button } from '../primitives/Button.js';
import { Icon } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';

export interface DeclarationProps {
  title: string;
  statements: readonly string[];
  submitLabel: string;
  lang?: Lang;
  /** The name of the checkbox in the form. */
  name?: string;
  /** The place field (a TextField of the host). */
  place?: ReactNode;
}

export function Declaration({
  title,
  statements,
  submitLabel,
  lang = 'en',
  name,
  place,
}: DeclarationProps): ReactElement {
  const titleId = useId();
  return (
    <section className="rb-declare" aria-labelledby={titleId}>
      <h2 id={titleId}>{title}</h2>
      <ol>
        {statements.map((statement) => (
          <li key={statement}>{statement}</li>
        ))}
      </ol>
      {place}
      <label className="rb-choice rb-declare-check">
        <input type="checkbox" name={name} required />
        <span>{t(lang, 'declare.confirm')}</span>
      </label>
      <p className="rb-inline-warning">
        <Icon name="lock" />
        {t(lang, 'declare.lock')}
      </p>
      <div className="rb-actions">
        <Button variant="primary" type="submit">
          {submitLabel}
        </Button>
      </div>
    </section>
  );
}
