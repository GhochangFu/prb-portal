// The phone menu button (shown under 720px). It shows the state that its host keeps: the host
// gives `open` and `onToggle`, and puts the menu in the element with the id `controls`. No client
// directive: the host is a client component (PortalHeader, the console shell).
import type { ReactElement, Ref } from 'react';
import { Icon } from '../primitives/Icon.js';
import { type Lang, t } from '../text/i18n.js';

export interface MenuButtonProps {
  lang: Lang;
  /** The id of the menu element. */
  controls: string;
  open: boolean;
  onToggle: () => void;
  /** The host puts the focus back on the button when Escape closes the menu. */
  ref?: Ref<HTMLButtonElement> | undefined;
  /** True before hydration: with no JavaScript the button can do nothing, and the menu shows. */
  hidden?: boolean | undefined;
}

export function MenuButton({
  lang,
  controls,
  open,
  onToggle,
  ref,
  hidden,
}: MenuButtonProps): ReactElement {
  return (
    <button
      ref={ref}
      type="button"
      className="rb-btn rb-btn-secondary rb-btn-sm rb-menu-btn"
      aria-expanded={open}
      aria-controls={controls}
      hidden={hidden}
      onClick={onToggle}
    >
      <Icon name="menu" />
      {t(lang, 'shell.menu')}
    </button>
  );
}
