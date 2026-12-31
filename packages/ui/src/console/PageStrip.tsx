'use client';
// The strip at the top of each console page (R1-161): the breadcrumb, the h1, the meta line, the
// lead and the actions. The shell gives the place of the page (its group and its function), so a
// page gives only its own texts. "At most one primary button", as PageHeader.
import { createContext, type ReactElement, useContext } from 'react';
import type { PageHeaderAction } from '../content/PageHeader.js';
import { Button } from '../primitives/Button.js';
import { Icon, type IconName } from '../primitives/Icon.js';
import { CONSOLE_TEXT } from './text.js';

export interface ConsolePlace {
  /** The title of the group of the menu. */
  group: string;
  /** The function of the page. */
  label: string;
  href: string;
  /** True on the page of the function; false on a page below it. */
  exact: boolean;
}

/** Undefined on a page of no function (the home page, the sign-in pages). */
export const ConsolePlaceContext = createContext<ConsolePlace | undefined>(undefined);

export interface PageStripProps {
  title: string;
  /** The language of a title that is not English: a Bengali name. */
  titleLang?: 'bn' | undefined;
  meta?: string | undefined;
  lead?: string | undefined;
  /** A badge beside the title. */
  badge?: string | undefined;
  /** The icon of the card of a sign-in page. */
  icon?: IconName | undefined;
  actions?: readonly PageHeaderAction[] | undefined;
}

/** 2 or more primary actions throw. */
export function PageStrip({
  title,
  titleLang,
  meta,
  lead,
  badge,
  icon,
  actions = [],
}: PageStripProps): ReactElement {
  const place = useContext(ConsolePlaceContext);
  if (actions.filter((a) => a.variant === 'primary').length > 1) {
    throw new Error('PageStrip: at most one primary action');
  }
  return (
    <div className="rb-console-strip">
      {icon === undefined ? null : (
        <span className="rb-console-strip-icon">
          <Icon name={icon} />
        </span>
      )}
      <div className="rb-console-strip-text">
        {place === undefined ? null : (
          <nav aria-label={CONSOLE_TEXT.trailLabel}>
            <ol className="rb-console-trail">
              <li>{place.group}</li>
              <li>{place.exact ? place.label : <a href={place.href}>{place.label}</a>}</li>
            </ol>
          </nav>
        )}
        <div className="rb-console-strip-title">
          <h1 lang={titleLang}>{title}</h1>
          {badge === undefined ? null : <span className="rb-badge rb-badge-neutral">{badge}</span>}
          {meta === undefined ? null : <p className="rb-console-strip-meta">{meta}</p>}
        </div>
        {lead === undefined ? null : <p className="rb-console-strip-lead">{lead}</p>}
      </div>
      {actions.length === 0 ? null : (
        <div className="rb-console-strip-actions">
          {actions.map((action) => (
            <Button key={action.href} variant={action.variant} href={action.href}>
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
