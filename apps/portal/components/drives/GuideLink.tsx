// The quiet link to the guide "How to apply" of a drive (R1-150): the list of the advertisements
// after the log-in, and a draft of My applications.
import { Button, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { guideHref } from '../../lib/drive-paths';

export function GuideLink({
  lang,
  driveCode,
  name,
}: {
  lang: Lang;
  driveCode: string;
  name: string;
}): ReactElement {
  return (
    <Button variant="tertiary" href={guideHref(driveCode, lang)}>
      {t(lang, 'guide.link')}
      <span className="rb-sr">: {name}</span>
    </Button>
  );
}
