// The name of a drive in a heading (R1-97). Each part between 2 slashes is a `.rb-namepart`: a line
// ends after a slash, and never starts with one. The text itself does not change.
import { Fragment, type ReactElement } from 'react';

export function DriveName({ name }: { name: string }): ReactElement {
  const parts = name.split(/(?<= \/) /);
  if (parts.length === 1) return <>{name}</>;
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index === 0 ? null : ' '}
          <span className="rb-namepart">{part}</span>
        </Fragment>
      ))}
    </>
  );
}
