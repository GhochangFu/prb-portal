'use client';
// A client host for the `menu-button` fixture: it keeps the open state and renders the menu that
// the button controls. The gallery page is a server component and cannot give `onToggle`.
import { type ReactElement, useId, useState } from 'react';
import { MenuButton } from '../shell/MenuButton.js';
import { type Lang, t } from '../text/i18n.js';

export function MenuButtonHost({ lang }: { lang: Lang }): ReactElement {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="rb-header-in">
      <MenuButton
        lang={lang}
        controls={id}
        open={open}
        onToggle={() => {
          setOpen(!open);
        }}
      />
      <nav className="rb-nav" id={id} aria-label={t(lang, 'shell.navLabel')} data-open={open}>
        <div className="rb-nav-in">
          <a href={lang === 'bn' ? '/bn' : '/'}>{t(lang, 'nav.home')}</a>
        </div>
      </nav>
    </div>
  );
}
