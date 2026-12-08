// What a list shows when it has nothing yet: a title, what comes here and when, and the one action
// that fills it. No illustration, no emoji (EmptyState README).
import type { ReactElement } from 'react';
import { Button } from '../primitives/Button.js';

export interface EmptyStateProps {
  title: string;
  body: string;
  action?: { label: string; href: string };
}

export function EmptyState({ title, body, action }: EmptyStateProps): ReactElement {
  return (
    <div className="rb-empty">
      <h3>{title}</h3>
      <p>{body}</p>
      {action === undefined ? null : (
        <Button variant="secondary" href={action.href}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
