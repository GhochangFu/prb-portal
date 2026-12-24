// The points of a configuration draft that a person must know (R1-108): the warnings of the admin
// group, and for version 2 or higher the steps of a corrigendum (design §8.4).
import { Notice } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftView } from '../../lib/draft-view';
import './drive-drafts.css';

export function DraftWarnings({ warnings }: Pick<DraftView, 'warnings'>): ReactNode {
  if (warnings.length === 0) return null;
  return (
    <div className="draft-points">
      <Notice tone="warning" title={DRAFT_TEXT.warningsTitle}>
        <ul className="draft-points-list">
          {warnings.map(({ code }) => (
            <li key={code}>{DRAFT_TEXT.warnings[code]}</li>
          ))}
        </ul>
      </Notice>
    </div>
  );
}

export function Corrigendum(): ReactElement {
  return (
    <section aria-labelledby="corrigendum">
      <h2 id="corrigendum">{DRAFT_TEXT.corrigendumHeading}</h2>
      <Notice tone="warning">{DRAFT_TEXT.corrigendumLimit}</Notice>
      <p>{DRAFT_TEXT.corrigendumLead}</p>
      <ol>
        {DRAFT_TEXT.corrigendumSteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </section>
  );
}
