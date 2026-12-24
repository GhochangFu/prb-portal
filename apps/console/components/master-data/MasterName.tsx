// A name of a master row (R1-107): lang="bn" for a Bengali text.
import type { ReactNode } from 'react';
import { langOf } from '../../lib/navigation';

export function MasterName({ text }: { text: string }): ReactNode {
  const lang = langOf(text);
  return lang === undefined ? text : <span lang={lang}>{text}</span>;
}
