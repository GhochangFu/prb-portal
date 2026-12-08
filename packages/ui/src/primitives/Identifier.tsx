// An identifier (registration or application number). It stays in Latin characters and in the
// mono font, also on Bengali pages (ux §8, owner answer 4): the text never goes through
// toBengaliDigits.
import type { ReactElement } from 'react';

export function Identifier({ children }: { children: string }): ReactElement {
  return <span className="rb-id">{children}</span>;
}
