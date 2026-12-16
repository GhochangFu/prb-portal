// What a list shows when it has nothing yet: a title, what comes here and when, and the one action
// that fills it. No illustration, no emoji (EmptyState README).
import type { ReactElement } from 'react';
import { Button } from '../primitives/Button.js';

export interface EmptyStateProps {
  title: string;
  body: string;
  action?: { label: string; href: string };
  /** The level of the title: 2 when the empty state is right under the h1 of the page (R1-23). */
  headingLevel?: 2 | 3;
}

export function EmptyState({
  title,
  body,
  action,
  headingLevel = 3,
}: EmptyStateProps): ReactElement {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className="rb-empty">
      <Heading>{title}</Heading>
      <p>{body}</p>
      {action === undefined ? null : (
        <Button variant="secondary" href={action.href}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
