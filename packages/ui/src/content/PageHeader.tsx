// The title block of a page: one h1, the meta line and the lead under it, then the actions.
// "Never put a label above the title" and "at most one primary button" (PageHeader README).
import type { ReactElement } from 'react';
import { Button } from '../primitives/Button.js';

export interface PageHeaderAction {
  label: string;
  href: string;
  variant: 'primary' | 'secondary' | 'tertiary';
}

export interface PageHeaderProps {
  title: string;
  meta?: string;
  lead?: string;
  actions?: readonly PageHeaderAction[];
}

/** 2 or more primary actions throw. */
export function PageHeader({ title, meta, lead, actions = [] }: PageHeaderProps): ReactElement {
  if (actions.filter((a) => a.variant === 'primary').length > 1) {
    throw new Error('PageHeader: at most one primary action');
  }
  return (
    <div className="rb-pagehead">
      <div>
        <h1>{title}</h1>
        {meta === undefined ? null : <p className="rb-pagehead-meta">{meta}</p>}
        {lead === undefined ? null : <p className="rb-pagehead-lead">{lead}</p>}
      </div>
      {actions.length === 0 ? null : (
        <div className="rb-pagehead-actions">
          {actions.map((action) => (
            <Button key={action.href} variant={action.variant} href={action.href}>
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
