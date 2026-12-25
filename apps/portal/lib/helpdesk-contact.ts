// The contact of the helpdesk in a message (R1-122). The values come only from site-settings.json.
import { loadSiteSettings, type SiteSettings } from '@prb/ui';

/** ` (helpline, e-mail address)` with the values that the Board gave, or an empty text. */
export function helpdeskContact(
  { helpline, email }: Pick<SiteSettings, 'helpline' | 'email'> = loadSiteSettings(),
): string {
  const values = [helpline, email].filter((value) => value !== '');
  return values.length === 0 ? '' : ` (${values.join(', ')})`;
}
