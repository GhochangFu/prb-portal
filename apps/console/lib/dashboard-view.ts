// The texts and the figures of the dashboard (the notes table of the R1-24 test cases). The
// times are in the time zone Asia/Kolkata (IST).

/** Figures older than this show the notice of old figures. The job runs each minute. */
export const STALE_SECONDS = 300;

const IST = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function istParts(iso: string): Record<'hour' | 'minute' | 'day' | 'month' | 'year', string> {
  const parts = IST.formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    hour: part('hour'),
    minute: part('minute'),
    day: part('day'),
    month: part('month'),
    year: part('year'),
  };
}

/** 'HH:MM' in IST: the minute of the time, not rounded. */
export function formatIstTime(iso: string): string {
  const p = istParts(iso);
  return `${p.hour}:${p.minute}`;
}

/** 'Calculated at 15:29 IST on 8 December 2026' */
export function calculatedText(iso: string): string {
  const p = istParts(iso);
  return `Calculated at ${p.hour}:${p.minute} IST on ${p.day} ${p.month} ${p.year}`;
}

/** 'Figures updated at 15:29 IST.' (the live region after a refresh) */
export function updatedText(iso: string): string {
  return `Figures updated at ${formatIstTime(iso)} IST.`;
}

/** The notice of old figures, or undefined when the figures are 300 s old or less. */
export function staleText(calculatedAt: string, now: Date): string | undefined {
  const age = now.getTime() - new Date(calculatedAt).getTime();
  if (age <= STALE_SECONDS * 1000) return undefined;
  return `These figures were calculated at ${formatIstTime(calculatedAt)} IST. The calculation has not run since then.`;
}

const STATE_LABELS: Readonly<Record<string, string>> = {
  draft: 'Draft',
  submitted: 'Submitted',
};

const NOT_GIVEN = 'Not given';

// The list of districts has only West Bengal. A candidate of another state types the district, so the
// application has no district code (R1-165).
const OTHER_STATE = 'Other state';

/** The kind of the value of a dashboard table. */
export type Dimension = 'state' | 'district' | 'other';

/**
 * The name of the value (R1-162), else a word for a state, else the value as it is; null: "Not
 * given", or "Other state" for a district.
 */
export function valueLabel(dimension: Dimension, value: string | null, name?: string): string {
  if (value === null) return dimension === 'district' ? OTHER_STATE : NOT_GIVEN;
  if (name !== undefined) return name;
  if (dimension === 'state' && Object.hasOwn(STATE_LABELS, value)) {
    return STATE_LABELS[value] as string;
  }
  return value;
}

export interface StatsLike {
  applications: number;
  byState: readonly { value: string | null; count: number }[];
}

/** "Applications", then 1 figure for each state. No invented count and no count of today. */
export function figuresOf(stats: StatsLike): { label: string; count: number }[] {
  return [
    { label: 'Applications', count: stats.applications },
    ...stats.byState.map((s) => ({ label: valueLabel('state', s.value), count: s.count })),
  ];
}
