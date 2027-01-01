// The 2 grids of the detail pages and of the forms (R1-161). They only place their content, and the
// width of the grid decides the number of columns.
// No client directive: a server page can render them.
import type { ReactElement, ReactNode } from 'react';

/** The cards of a detail page: 2 columns where there is room for them. */
export function DetailGrid({ children }: { children: ReactNode }): ReactElement {
  return <div className="rb-console-details">{children}</div>;
}

/** The fields of a form: short fields side by side. A group, a text area and the buttons take the
 * full width. */
export function FormGrid({ children }: { children: ReactNode }): ReactElement {
  return <div className="rb-console-fields">{children}</div>;
}
