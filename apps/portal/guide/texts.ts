// The sentences of a guide (R1-144). The order for a field: the drive file, then the field in
// texts/general.json, then the sentence of its kind. The label and the help text come from the page.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { GuideText } from '../lib/guide-format.ts';
import { stepTexts, type DriveFile, type TextValue } from './drive-file.ts';
import type { Mark } from './page-fields.ts';

const general = z.strictObject({
  kinds: z.record(z.string(), z.string().min(1)),
  optional: z.string().min(1),
  part: z.string().min(1),
  steps: z.record(z.string(), stepTexts),
});

export type GeneralTexts = z.infer<typeof general>;

export function readGeneralTexts(): GeneralTexts {
  const file = new URL('texts/general.json', import.meta.url);
  return general.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export function toText(value: TextValue): GuideText {
  return typeof value === 'string' ? { en: value } : value;
}

function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

export interface TextSource {
  general: GeneralTexts;
  drive: DriveFile;
}

/** The title and the first sentence. `key` is the entry of general.json, `title` that of the page. */
export function stepTextOf(
  { general: { steps, part }, drive }: TextSource,
  step: { id: string; key: string; title?: string | undefined },
  place: { index: number; count: number },
): { title: GuideText; lead: GuideText } {
  const own = drive.texts[step.id];
  const shared = steps[step.key];
  const title = own?.title ?? step.title ?? shared?.title;
  const lead = own?.lead ?? shared?.lead;
  if (title === undefined || lead === undefined)
    throw new Error(`No text for the step ${step.id}.`);
  const text = toText(title);
  if (place.count === 1) return { title: text, lead: toText(lead) };
  const values = { n: String(place.index + 1), total: String(place.count) };
  return {
    title: {
      en: fill(part, { ...values, title: text.en }),
      // Numbers only: general.json has no Bengali sentence before the check of the Board.
      ...(text.bn === undefined ? {} : { bn: `${text.bn} (${values.n}/${values.total})` }),
    },
    lead: toText(lead),
  };
}

/** What the candidate does in the field, and 1 more sentence. */
export function fieldTextOf(
  { general: { steps, kinds, optional }, drive }: TextSource,
  step: { id: string; key: string },
  mark: Mark,
): { action: GuideText; note?: GuideText } {
  const own = drive.texts[step.id]?.fields?.[mark.id];
  const shared = steps[step.key]?.fields?.[mark.id];
  const byKind = kinds[mark.kind];
  if (byKind === undefined) throw new Error(`No text for a field of the kind ${mark.kind}.`);
  const action = own?.action ?? shared?.action ?? fill(byKind, { label: mark.label });
  const canBeEmpty =
    !mark.required && ['text', 'number', 'date', 'select', 'choice'].includes(mark.kind);
  const note = own?.note ?? shared?.note ?? (canBeEmpty ? optional : undefined);
  return { action: toText(action), ...(note === undefined ? {} : { note: toText(note) }) };
}
