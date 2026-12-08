'use client';
// An error of the root layout: this page replaces the layout, so it has its own html and body. The
// text of en.json or bn.json in the language of the path, with no technical detail and no digest
// (design §16).
import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import { languageHref, langOfPath, PageHeader, t } from '@prb/ui';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

export default function GlobalError(): ReactElement {
  const lang = langOfPath(usePathname());
  return (
    <html lang={lang}>
      <body>
        <title>{t(lang, 'error.serverTitle')}</title>
        <main>
          <PageHeader title={t(lang, 'error.serverTitle')} lead={t(lang, 'error.serverBody')} />
          <p>
            <a href={languageHref('/', lang)}>{t(lang, 'error.home')}</a>
          </p>
        </main>
      </body>
    </html>
  );
}
