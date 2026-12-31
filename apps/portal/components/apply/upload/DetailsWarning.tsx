// The warning before the documents with details (R1-153, owner request): the candidate types the
// details, and nobody compares them at this time. It is not announced: it is not news.
import { Notice, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';

export function DetailsWarning({ lang }: { lang: Lang }): ReactElement {
  return (
    <Notice tone="warning" title={t(lang, 'upload.details.warning.title')}>
      {t(lang, 'upload.details.warning.text')}
    </Notice>
  );
}
