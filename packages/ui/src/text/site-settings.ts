// The contact details of the Board, from one settings file (owner answer 10).
import committed from '../../site-settings.json' with { type: 'json' };

export interface SiteSettings {
  address: string;
  addressBn: string;
  /** The helpdesk of the portal: 1 or more numbers with ` / ` between them. */
  helpline: string;
  /** The hours of the helpdesk. */
  hours: string;
  email: string;
}

/** Each contact detail of the Board (R1-104): the help page and the policies read them from here. */
export interface BoardSettings extends SiteSettings {
  hoursBn: string;
  officePhone: string;
  officeHours: string;
  officeHoursBn: string;
  /** The official website of the Board, without `https://`. */
  website: string;
}

/** The 2 values that must not be empty. Empty means "not given": the page leaves the line out. */
const NOT_EMPTY = new Set<keyof BoardSettings>(['address', 'addressBn']);

/**
 * Checks the settings and returns the known values. Each value must be a string; `address` and
 * `addressBn` must not be empty. Default: the committed `site-settings.json`.
 */
export function loadSiteSettings(raw: unknown = committed): BoardSettings {
  const source: Readonly<Record<string, unknown>> =
    typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const value = (name: keyof BoardSettings): string => {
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
    hoursBn: value('hoursBn'),
    officePhone: value('officePhone'),
    officeHours: value('officeHours'),
    officeHoursBn: value('officeHoursBn'),
    website: value('website'),
  };
}
