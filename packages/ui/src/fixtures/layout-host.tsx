'use client';
// A client host for the step card of the layout-A fixtures: it gives the `form` and the handler of
// "Save draft" (a no-op). The gallery page is a server component and cannot give a function.
import type { ReactElement, ReactNode } from 'react';
import { StepCard } from '../layout/StepCard.js';
import type { Lang } from '../text/i18n.js';

export function StepCardHost(props: {
  lang: Lang;
  id: string;
  title: string;
  step: number;
  total: number;
  draftSavedAt?: string | undefined;
  children: ReactNode;
}): ReactElement {
  const { children, ...card } = props;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <StepCard {...card} onSaveDraft={() => undefined}>
        {children}
      </StepCard>
    </form>
  );
}
