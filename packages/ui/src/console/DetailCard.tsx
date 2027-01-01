// The card of 1 part of a detail page or of a form page (R1-161): its title, its values as a list of
// terms, and more content. With an id, the card is a named section and a target of PartsList.
// No client directive: a server page can render it.
import type { ReactElement, ReactNode, Ref } from 'react';

export interface DetailCardProps {
  /** The id of the section. The id of its title is `<id>-heading`. */
  id?: string | undefined;
  /** Another id for the title, for an earlier id that links and scripts use. */
  headingId?: string | undefined;
  /** False: the section has no name, because a table in it has the same name. */
  named?: boolean;
  /** No title: the card is a plain box. */
  title?: string | undefined;
  /** True: a script or a link can put the focus on the title. */
  focusable?: boolean;
  /** For a script that puts the focus on the title. */
  titleRef?: Ref<HTMLHeadingElement>;
  rows?: readonly { label: string; value: ReactNode }[];
  /** `danger`: the card of an action that removes, refuses or stops something. */
  tone?: 'danger' | undefined;
  children?: ReactNode;
}

export function DetailCard({
  id,
  headingId = id === undefined ? undefined : `${id}-heading`,
  named = true,
  title,
  focusable = false,
  titleRef,
  rows,
  tone,
  children,
}: DetailCardProps): ReactElement {
  const className = tone === 'danger' ? 'rb-console-detail rb-console-danger' : 'rb-console-detail';
  const content = (
    <>
      {title === undefined ? null : (
        <h2 id={headingId} tabIndex={focusable ? -1 : undefined} ref={titleRef}>
          {title}
        </h2>
      )}
      {rows === undefined ? null : (
        <dl className="rb-console-rows">
          {rows.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children === undefined ? null : <div className="rb-console-detail-body">{children}</div>}
    </>
  );
  if (title === undefined) {
    return (
      <div className={className} id={id}>
        {content}
      </div>
    );
  }
  return (
    <section className={className} id={id} aria-labelledby={named ? headingId : undefined}>
      {content}
    </section>
  );
}
