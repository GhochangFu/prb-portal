// The contact details of the Board, from one settings file (owner answer 10).
import committed from '../../site-settings.json' with { type: 'json' };

export interface SiteSettings {
  address: string;
  addressBn: string;
  helpline: string;
  hours: string;
  email: string;
}

/** The 2 values that must not be empty. The Board gives the others later; empty means "not yet". */
const NOT_EMPTY = new Set<keyof SiteSettings>(['address', 'addressBn']);

/**
 * Checks the settings and returns the 5 values. Each value must be a string; `address` and
 * `addressBn` must not be empty. Default: the committed `site-settings.json`.
 */
export function loadSiteSettings(raw: unknown = committed): SiteSettings {
  const source: Readonly<Record<string, unknown>> =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const value = (name: keyof SiteSettings): string => {
    const v = source[name];
    if (typeof v !== 'string' || (NOT_EMPTY.has(name) && v === '')) {
      throw new Error(`site settings: ${name} is required`);
    }
    return v;
  };
  return {
    address: value('address'),
    addressBn: value('addressBn'),
    helpline: value('helpline'),
    hours: value('hours'),
    email: value('email'),
  };
}
