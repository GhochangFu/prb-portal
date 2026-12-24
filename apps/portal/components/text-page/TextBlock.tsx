// The parts of a text of the help and policy pages (R1-104).
import type { ReactElement } from 'react';
import type { ContactValues } from '../../lib/contact-text';
import type { Block, Item } from '../../lib/page-texts';
import { RichText } from './RichText';

function ListItem({ item, values }: { item: Item; values: ContactValues }): ReactElement {
  if (typeof item === 'string') {
    return (
      <li>
        <RichText text={item} values={values} />
      </li>
    );
  }
  return (
    <li>
      <strong>{`${item.label}:`}</strong> <RichText text={item.text} values={values} />
    </li>
  );
}

export function TextBlock({
  block,
  values,
}: {
  block: Block;
  values: ContactValues;
}): ReactElement {
  if (typeof block === 'string' || 'needs' in block) {
    return (
      <p>
        <RichText text={typeof block === 'string' ? block : block.text} values={values} />
      </p>
    );
  }
  if ('heading' in block) return <h3>{block.heading}</h3>;
  if ('questions' in block) {
    return (
      <div className="rb-text-faq">
        {block.questions.map(({ question, answer }) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>
              <RichText text={answer} values={values} />
            </p>
          </details>
        ))}
      </div>
    );
  }
  const items = 'list' in block ? block.list : block.steps;
  const lines = items.map((item, index) => <ListItem key={index} item={item} values={values} />);
  if ('steps' in block) return <ol className="rb-text-steps">{lines}</ol>;
  const labels = items.every((item) => typeof item !== 'string');
  return <ul className={labels ? 'rb-text-labels' : undefined}>{lines}</ul>;
}
