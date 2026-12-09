'use client';
// An error of a page (for example, the candidate group C does not answer): the text of en.json or
// bn.json in the language of the path, inside the shell, with no technical detail and no digest
// (design §16). Error boundaries of Next.js are client components.
import { languageHref, langOfPath, PageHeader, t } from '@prb/ui';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

export default function PageError(): ReactElement {
  const lang = langOfPath(usePathname());
  return (
    <>
      <PageHeader title={t(lang, 'error.serverTitle')} lead={t(lang, 'error.serverBody')} />
      <p>
        <a href={languageHref('/', lang)}>{t(lang, 'error.home')}</a>
      </p>
    </>
  );
}
