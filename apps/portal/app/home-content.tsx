// The content of the home page in one language. The real home page (p01) comes in R1-13.
import { type Lang, PageHeader, t } from '@prb/ui';
import type { ReactElement } from 'react';

export function HomeContent({ lang }: { lang: Lang }): ReactElement {
  return <PageHeader title={t(lang, 'home.title')} lead={t(lang, 'home.lead')} />;
}
