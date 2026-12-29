import type { ReactElement } from 'react';
import type { ViewText } from '../../lib/guide-view';

/** A text of the guide, with its language when the page has another one. */
export function GuideText({ value }: { value: ViewText }): ReactElement {
  return value.lang === undefined ? <>{value.text}</> : <span lang={value.lang}>{value.text}</span>;
}
