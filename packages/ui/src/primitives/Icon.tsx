// 15 icons have the Lucide shapes of `ICONS` of docs/ux/mockups/build.mjs (24 units). The 10 icons
// from `phone` have the shapes of docs/design-system/samples/orange-navy/sample.js (R1-96): the type
// of a text box, and the show-password button. Each icon has the same line thickness. An icon is
// decoration: it has `aria-hidden` and always comes before a text label (ux §9).
import type { ReactElement } from 'react';

export const ICON_NAMES = [
  'check',
  'alert',
  'info',
  'upload',
  'download',
  'close',
  'calendar',
  'clock',
  'file',
  'user',
  'printer',
  'pen',
  'menu',
  'search',
  'lock',
  'phone',
  'mail',
  'key',
  'card',
  'pin',
  'house',
  'shield',
  'hash',
  'eye',
  'eyeOff',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

const SHAPES: Readonly<Record<IconName, ReactElement>> = {
  check: <path d="M20 6 9 17l-5-5" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" x2="12" y1="8" y2="12" />
      <line x1="12" x2="12.01" y1="16" y2="16" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </>
  ),
  upload: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" x2="12" y1="3" y2="15" />
    </>
  ),
  download: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" x2="12" y1="15" y2="3" />
    </>
  ),
  close: (
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>
  ),
  calendar: (
    <>
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4" />
      <path d="M8 2v4" />
      <path d="M3 10h18" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </>
  ),
  file: (
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
    </>
  ),
  user: (
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>
  ),
  printer: (
    <>
      <polyline points="6 9 6 2 18 2 18 9" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect width="12" height="8" x="6" y="14" />
    </>
  ),
  pen: <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />,
  // New in R1-38 (not in the 12 icons of the design system).
  menu: (
    <>
      <line x1="4" x2="20" y1="12" y2="12" />
      <line x1="4" x2="20" y1="6" y2="6" />
      <line x1="4" x2="20" y1="18" y2="18" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  lock: (
    <>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  phone: (
    <path d="M5 3h4l2 5-2.5 1.8a12 12 0 0 0 5.7 5.7L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z" />
  ),
  mail: (
    <>
      <rect width="18" height="14" x="3" y="5" rx="2" />
      <path d="m3.5 7 8.5 6 8.5-6" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4.5" />
      <path d="M11.3 11.7 20 3" />
      <path d="m16 7 3 3" />
    </>
  ),
  card: (
    <>
      <rect width="18" height="14" x="3" y="5" rx="1.5" />
      <path d="M7 10h5" />
      <path d="M7 14h10" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21c-4.5-5-7-8.3-7-11.5a7 7 0 0 1 14 0c0 3.2-2.5 6.5-7 11.5z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  house: (
    <>
      <path d="m3 11 9-7 9 7" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M10 20v-6h4v6" />
    </>
  ),
  shield: <path d="m12 3 8 3v6c0 4.5-3.3 7.5-8 9-4.7-1.5-8-4.5-8-9V6z" />,
  hash: (
    <>
      <path d="M9 4 7 20" />
      <path d="m17 4-2 16" />
      <path d="M4 9h16.5" />
      <path d="M3.5 15H20" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12c2.5-4.5 6-7 10-7s7.5 2.5 10 7c-2.5 4.5-6 7-10 7s-7.5-2.5-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M2 12c2.5-4.5 6-7 10-7s7.5 2.5 10 7c-2.5 4.5-6 7-10 7s-7.5-2.5-10-7z" />
      <path d="m4 4 16 16" />
    </>
  ),
};

/** `<svg class="rb-icon">` with the shape of the name. An unknown name throws. */
export function Icon({ name }: { name: IconName }): ReactElement {
  if (!Object.hasOwn(SHAPES, name)) throw new Error(`Unknown icon: ${name}`);
  return (
    <svg className="rb-icon" viewBox="0 0 24 24" aria-hidden="true">
      {SHAPES[name]}
    </svg>
  );
}
