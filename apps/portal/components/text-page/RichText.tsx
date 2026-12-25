// A text of the help and policy pages with its values, the contact details as links (R1-104). The rest of the
// text is data: React writes it as characters. An open point `[GAP: …]` of a draft has a mark.
import { Fragment, type ReactElement } from 'react';
import { partsOf, telHref, type TextValues, type ValueName } from '../../lib/text-values';

const GAP = /(\[GAP: [^\]]*\])/;

function Plain({ text }: { text: string }): ReactElement {
  return (
    <>
      {text
        .split(GAP)
        .map((part, index) =>
          index % 2 === 1 ? (
            <mark key={index}>{part}</mark>
          ) : (
            <Fragment key={index}>{part}</Fragment>
          ),
        )}
    </>
  );
}

function Value({ name, value }: { name: ValueName; value: string }): ReactElement {
  if (name === 'email') return <a href={`mailto:${value}`}>{value}</a>;
  if (name === 'website') return <a href={`https://${value}`}>{value}</a>;
  if (name !== 'helpline' && name !== 'officePhone') return <>{value}</>;
  // 2 numbers in 1 value: each number is its own link.
  return (
    <>
      {value.split(' / ').map((number, index) => (
        <Fragment key={number}>
          {index === 0 ? null : ' / '}
          <a href={telHref(number)}>{number}</a>
        </Fragment>
      ))}
    </>
  );
}

export function RichText({ text, values }: { text: string; values: TextValues }): ReactElement {
  return (
    <>
      {partsOf(text).map((part, index) =>
        'name' in part ? (
          <Value key={index} name={part.name} value={values[part.name]} />
        ) : (
          <Plain key={index} text={part.text} />
        ),
      )}
    </>
  );
}
