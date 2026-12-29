// The pictures of a guide (R1-144). Each screen gets 2 sets: the page at 1280 px and at 390 px. The
// boxes of the fields come from the same moment as the picture, so a mark is always on its field.
import { createHash } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import type { GuideBox, GuideShot } from '../lib/guide-format.ts';
import { problemOf } from './guard.ts';
import { MARK_ATTRIBUTE, readMarks, shownText, type Mark } from './page-fields.ts';
import { boxInPicture, partsOf, type PlacedField } from './parts.ts';

/**
 * The 2 sets. The browser has 2 device pixels for 1 CSS pixel: the phone picture uses them (a phone
 * has such a display), the desktop picture has 1 pixel for each CSS pixel, so it is small.
 */
export const SETS = {
  desktop: { width: 1280, height: 900, scale: 1 },
  phone: { width: 390, height: 844, scale: 2 },
} as const;
export type SetName = keyof typeof SETS;
const SET_NAMES = ['desktop', 'phone'] as const;

export const DEVICE_SCALE = 2;
const MAX_BYTES = 200 * 1024;
const QUALITIES = [0.82, 0.7, 0.55, 0.4, 0.25];
/** The space around the fields of a part, in CSS pixels. */
const PAD = 24;
/** The space between a field and its mark, in CSS pixels. */
const MARK_PAD = 5;
/** A smaller picture does not show where the candidate is. CSS pixels. */
const LEAST = { desktop: { width: 760, height: 480 }, phone: { width: 390, height: 640 } } as const;

export interface Picture {
  shot: GuideShot;
  bytes: Buffer;
}

export interface TakenField {
  mark: Mark;
  boxes: { desktop: GuideBox; phone?: GuideBox };
}

export interface TakenPart {
  pictures: Record<SetName, Picture>;
  fields: TakenField[];
}

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CameraOptions {
  page: Page;
  /** An empty page of the same browser: it makes the WebP files. */
  darkroom: Page;
  /** The texts that no picture can show. */
  secrets: () => readonly string[];
}

export interface TakeOptions {
  /** The CSS selector of the area that the picture shows. */
  root: string;
  /** More elements for the pointer: the ID and the element. */
  marks?: Readonly<Record<string, Locator>>;
  /** The mark that the pointer shows first: the order of the work is not the order of the page. */
  first?: string;
  /** Only these fields, when the area has more. */
  only?: readonly string[];
  /** The area is a window over the page: the picture shows it as the visitor sees it. */
  overlay?: boolean;
}

interface Seen {
  marks: Mark[];
  area: Area;
}

type Placed = PlacedField & { mark: Mark };

export interface Camera {
  take(name: string, options: TakeOptions): Promise<TakenPart[]>;
  /** A picture that is ready already (the page of the PDF). */
  develop(name: string, set: SetName, png: Buffer): Promise<Picture>;
}

/** The area in whole pixels, to the line `bottom`. */
function clampArea(area: Area, bottom: number): Area {
  const x = Math.max(0, Math.floor(area.x));
  const y = Math.max(0, Math.floor(area.y));
  return { x, y, width: Math.ceil(area.x + area.width) - x, height: Math.ceil(bottom) - y };
}

/**
 * The part of the area that a picture shows: the fields with some space around them, and above them
 * as much of the page as a picture of the least height has.
 */
export function areaOfPart(area: Area, boxes: readonly GuideBox[], set: SetName): Area {
  const least = LEAST[set].height;
  const end = area.y + area.height;
  const top = boxes.length === 0 ? area.y : Math.min(...boxes.map(({ y }) => y)) - PAD;
  const last = boxes.length === 0 ? top + least : Math.max(...boxes.map(({ y, h }) => y + h)) + PAD;
  const bottom = Math.min(end, Math.max(last, area.y + least));
  const start = Math.max(area.y, Math.min(top, bottom - least));
  // A small rest above the fields is better in the picture than a cut heading.
  return clampArea({ ...area, y: start - area.y < least / 2 ? area.y : start, height: 0 }, bottom);
}

export function createCamera({ page, darkroom, secrets }: CameraOptions): Camera {
  async function develop(name: string, set: SetName, png: Buffer): Promise<Picture> {
    for (const quality of QUALITIES) {
      const made = await darkroom.evaluate(
        async ([data, level]) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          canvas.getContext('2d')?.drawImage(image, 0, 0);
          return {
            url: canvas.toDataURL('image/webp', level),
            width: canvas.width,
            height: canvas.height,
          };
        },
        [png.toString('base64'), quality] as [string, number],
      );
      if (!made.url.startsWith('data:image/webp')) throw new Error('The browser makes no WebP.');
      const bytes = Buffer.from(made.url.slice(made.url.indexOf(',') + 1), 'base64');
      if (bytes.length > MAX_BYTES) continue;
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
      return {
        shot: { file: `${name}-${set}-${hash}.webp`, width: made.width, height: made.height },
        bytes,
      };
    }
    throw new Error(`The picture ${name} is too large.`);
  }

  async function look(root: string, set: SetName, overlay: boolean): Promise<Seen> {
    // The layout is ready: the fonts are there, and nothing moves. No box has the focus ring: the mark
    // of the guide shows the field.
    await page.evaluate(async () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const area = await page.evaluate(
      ([selector, inWindow, leastWidth, pad]) => {
        const node = document.querySelector(selector);
        if (node === null) throw new Error(`The page has no area ${selector}.`);
        const rect = node.getBoundingClientRect();
        const y = rect.top + (inWindow ? 0 : scrollY);
        if (inWindow) return { x: rect.left, y, width: rect.width, height: rect.height };
        // The empty space at the 2 sides of a narrow page is not in the picture.
        const parts = [
          ...node.querySelectorAll('h1, h2, h3, p, label, input, select, button, a, td'),
        ]
          .map((part) => part.getBoundingClientRect())
          .filter(({ width, height }) => width > 1 && height > 1);
        const middle = (rect.left + rect.right) / 2;
        const half = Math.max(
          leastWidth / 2,
          ...parts.map(({ left, right }) => Math.max(middle - left, right - middle) + pad),
        );
        const left = Math.max(rect.left, middle - half);
        return {
          x: left + scrollX,
          y,
          width: Math.min(rect.right, middle + half) - left,
          height: rect.height,
        };
      },
      [root, overlay, LEAST[set].width, PAD * 2] as [string, boolean, number, number],
    );
    const marks = await readMarks(page, root);
    if (!overlay) return { marks, area };
    const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
    return {
      area,
      marks: marks.map((mark) => ({
        ...mark,
        box: { ...mark.box, x: mark.box.x - scroll.x, y: mark.box.y - scroll.y },
      })),
    };
  }

  async function setWidth(set: SetName, overlay: boolean): Promise<void> {
    const { width, height } = SETS[set];
    await page.setViewportSize({ width, height: overlay ? 1300 : height });
  }

  async function take(name: string, options: TakeOptions): Promise<TakenPart[]> {
    const { root, marks = {}, first, only, overlay = false } = options;
    for (const [id, target] of Object.entries(marks)) {
      await target.evaluate(
        (node, [key, value]) => {
          node.setAttribute(key, value);
        },
        [MARK_ATTRIBUTE, id] as [string, string],
      );
    }
    const seen = {} as Record<SetName, Seen>;
    for (const set of SET_NAMES) {
      await setWidth(set, overlay);
      seen[set] = await look(root, set, overlay);
      // The guard reads the page at each width: a text can show at 1 width only.
      const problem = problemOf(await shownText(page, 'body'), secrets());
      if (problem !== null) throw new Error(`No picture of ${name}: the page shows "${problem}".`);
    }
    const phoneBoxes = new Map(seen.phone.marks.map((mark) => [mark.id, mark.box]));
    const placed: Placed[] = seen.desktop.marks
      .filter(({ id }) => only === undefined || only.includes(id))
      .map((mark) => ({
        id: mark.id,
        mark,
        desktop: mark.box,
        phone: phoneBoxes.get(mark.id),
      }));
    if (first !== undefined) {
      placed.sort((a, b) => Number(b.id === first) - Number(a.id === first));
    }
    const parts = placed.length === 0 ? [[]] : partsOf(placed);
    const pictures: Record<SetName, Picture[]> = { desktop: [], phone: [] };
    const areas: Record<SetName, Area[]> = { desktop: [], phone: [] };
    for (const set of SET_NAMES) {
      await setWidth(set, overlay);
      for (const [index, part] of parts.entries()) {
        const boxes = part.flatMap((field) => {
          const box = field[set];
          return box === undefined ? [] : [box];
        });
        const clip = overlay
          ? clampArea(seen[set].area, seen[set].area.y + seen[set].area.height)
          : areaOfPart(seen[set].area, boxes, set);
        const png = await page.screenshot({
          clip,
          fullPage: !overlay,
          scale: SETS[set].scale === 1 ? 'css' : 'device',
          animations: 'disabled',
          caret: 'hide',
        });
        const file = parts.length === 1 ? name : `${name}-${String(index + 1)}`;
        pictures[set].push(await develop(file, set, png));
        areas[set].push(clip);
      }
    }
    await setWidth('desktop', false);
    return parts.map((part, index) => {
      const pictureOf = (set: SetName): Picture => {
        const picture = pictures[set][index];
        if (picture === undefined) throw new Error(`No picture of ${name}.`);
        return picture;
      };
      const placeOf = (set: SetName, box: GuideBox | undefined): GuideBox | undefined => {
        const corner = areas[set][index];
        return box === undefined || corner === undefined
          ? undefined
          : boxInPicture(
              {
                x: box.x - MARK_PAD,
                y: box.y - MARK_PAD,
                w: box.w + 2 * MARK_PAD,
                h: box.h + 2 * MARK_PAD,
              },
              corner,
              SETS[set].scale,
              pictureOf(set).shot,
            );
      };
      return {
        pictures: { desktop: pictureOf('desktop'), phone: pictureOf('phone') },
        fields: part.map((field) => {
          const desktop = placeOf('desktop', field.desktop);
          const phone = placeOf('phone', field.phone);
          if (desktop === undefined)
            throw new Error(`${name}: "${field.id}" is not in the picture.`);
          return {
            mark: field.mark,
            boxes: { desktop, ...(phone === undefined ? {} : { phone }) },
          };
        }),
      };
    });
  }

  return { take, develop };
}
