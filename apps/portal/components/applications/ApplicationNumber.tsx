// "Application number <number>" (R1-23, R1-143). A draft has no number.
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { Identifier, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';

export function ApplicationNumber({
  lang,
  item: { applicationNo },
  className,
}: {
  lang: Lang;
  item: ApplicationListItem;
  className: string;
}): ReactElement | null {
  if (applicationNo === null) return null;
  return (
    <p className={className}>
      {`${t(lang, 'submitted.number')} `}
      <Identifier>{applicationNo}</Identifier>
    </p>
  );
}
