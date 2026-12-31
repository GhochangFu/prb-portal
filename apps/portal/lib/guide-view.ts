// The values of the page "How to apply" (R1-144) from the guide of a drive: each text in the
// language of the page, or in English with its language.
import type { Lang } from '@prb/ui';
import { guidePictureHref } from './drive-paths';
import type { Guide, GuideBox, GuideShot, GuideText } from './guide-format';

/** A text of the guide. `lang`: only when it is not the language of the page. */
export interface ViewText {
  text: string;
  lang?: 'en';
}

export interface ViewField {
  id: string;
  label: ViewText;
  help?: ViewText;
  action: ViewText;
  note?: ViewText;
}

/** 1 picture with the boxes of the fields. A field that is not in this picture has no box. */
export interface ViewShot {
  /** `both`: the only picture of the step. */
  screen: 'desktop' | 'phone' | 'both';
  src: string;
  width: number;
  height: number;
  boxes: (GuideBox | null)[];
}

export interface ViewStep {
  id: string;
  title: ViewText;
  lead: ViewText;
  shots: ViewShot[];
  fields: ViewField[];
}

export function viewText(text: GuideText, lang: Lang): ViewText {
  if (lang === 'en') return { text: text.en };
  return text.bn === undefined ? { text: text.en, lang: 'en' } : { text: text.bn };
}

export type ViewRules = { title: ViewText; items: ViewText[] }[];

/** The rules of the guide (R1-160). `null`: it has none, or it is for another version of the drive. */
export function viewRules(
  guide: Guide,
  publishedVersion: number | null,
  lang: Lang,
): ViewRules | null {
  if (guide.rules === undefined || isOtherVersion(guide, publishedVersion)) return null;
  return guide.rules.map(({ title, items }) => ({
    title: viewText(title, lang),
    items: items.map((item) => viewText(item, lang)),
  }));
}

export function viewSteps(guide: Guide, lang: Lang): ViewStep[] {
  return guide.steps.map(({ id, title, lead, shots, fields }) => {
    const shotOf = (
      screen: ViewShot['screen'],
      { file, width, height }: GuideShot,
      boxes: (GuideBox | undefined)[],
    ): ViewShot => ({
      screen,
      src: guidePictureHref(guide.driveCode, file),
      width,
      height,
      boxes: boxes.map((box) => box ?? null),
    });
    const desktop = shotOf(
      shots.phone === undefined ? 'both' : 'desktop',
      shots.desktop,
      fields.map(({ boxes }) => boxes.desktop),
    );
    return {
      id,
      title: viewText(title, lang),
      lead: viewText(lead, lang),
      shots:
        shots.phone === undefined
          ? [desktop]
          : [
              desktop,
              shotOf(
                'phone',
                shots.phone,
                fields.map(({ boxes }) => boxes.phone),
              ),
            ],
      fields: fields.map((field) => ({
        id: field.id,
        label: viewText(field.label, lang),
        action: viewText(field.action, lang),
        ...(field.help === undefined ? {} : { help: viewText(field.help, lang) }),
        ...(field.note === undefined ? {} : { note: viewText(field.note, lang) }),
      })),
    };
  });
}

/** True when a part of the guide is shown in English on a page in another language. */
export function hasEnglishParts(steps: readonly ViewStep[]): boolean {
  return steps.some((step) =>
    [
      step.title,
      step.lead,
      ...step.fields.flatMap(({ label, help, action, note }) => [label, help, action, note]),
    ].some((text) => text?.lang !== undefined),
  );
}

/**
 * True when the drive has another published version than the pictures (R1-144 E). The API before
 * R1-144 gives no version: then the page cannot know it.
 */
export function isOtherVersion(guide: Guide, publishedVersion: number | null): boolean {
  return publishedVersion !== null && publishedVersion !== guide.configVersion;
}
