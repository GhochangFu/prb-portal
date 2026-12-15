// The math of the crop dialog (R1-15, design §12.1): the crop area keeps the shape of the target,
// stays inside the source at each edge and each zoom, and zooms from the largest area to 1 source
// pixel for 1 target pixel.
import { describe, expect, it } from 'vitest';
import {
  cropArea,
  initialCrop,
  initialView,
  moveCrop,
  rotateView,
  rotatedSize,
  type CropState,
  type CropView,
  type PixelSize,
} from '../components/apply/upload/crop-math.js';
import { cssPxOfCm, PRINT_CM } from '../components/apply/upload/print-size.js';

const PHOTO = { widthPx: 138, heightPx: 177 };
const SIGNATURE = { widthPx: 350, heightPx: 90 };

const SOURCES = [
  { widthPx: 1000, heightPx: 1000 },
  { widthPx: 4000, heightPx: 1000 },
  { widthPx: 600, heightPx: 3000 },
  { widthPx: 138, heightPx: 177 },
  { widthPx: 350, heightPx: 90 },
];

// The size of the crop area in source pixels.
function area(
  state: CropState,
  source: { widthPx: number; heightPx: number },
  target: { widthPx: number; heightPx: number },
): { w: number; h: number } {
  const ratio = target.widthPx / target.heightPx;
  const fullW = Math.min(source.widthPx, source.heightPx * ratio);
  return { w: fullW / state.zoom, h: fullW / ratio / state.zoom };
}

function expectInside(
  state: CropState,
  source: { widthPx: number; heightPx: number },
  target: { widthPx: number; heightPx: number },
): void {
  const { w, h } = area(state, source, target);
  const near = 1e-6;
  expect(state.x).toBeGreaterThanOrEqual(-near);
  expect(state.y).toBeGreaterThanOrEqual(-near);
  expect(state.x + w).toBeLessThanOrEqual(source.widthPx + near);
  expect(state.y + h).toBeLessThanOrEqual(source.heightPx + near);
  expect(state.zoom).toBeGreaterThanOrEqual(1);
  // At the highest zoom 1 source pixel is 1 target pixel (or zoom 1 for a small source).
  expect(w).toBeGreaterThanOrEqual(
    Math.min(target.widthPx, area({ x: 0, y: 0, zoom: 1 }, source, target).w) - near,
  );
}

describe('the crop math', () => {
  it('TC-R1-15-60 (crop math) the first crop area is the largest area in the middle', () => {
    const photo = initialCrop({ widthPx: 1000, heightPx: 1000 }, PHOTO);
    expect(photo.x).toBeCloseTo((1000 - (1000 * 138) / 177) / 2, 9);
    expect(photo.y).toBe(0);
    expect(photo.zoom).toBe(1);
    const signature = initialCrop({ widthPx: 1000, heightPx: 1000 }, SIGNATURE);
    expect(signature.x).toBe(0);
    expect(signature.y).toBeCloseTo((1000 - (1000 * 90) / 350) / 2, 9);
    expect(signature.zoom).toBe(1);
  });

  it('TC-R1-15-60 (crop math) the crop area stays in the source at each edge and each zoom', () => {
    for (const source of SOURCES) {
      for (const target of [PHOTO, SIGNATURE]) {
        let state = initialCrop(source, target);
        expectInside(state, source, target);
        const big = source.widthPx + source.heightPx;
        const moves = [
          { dx: -big },
          { dy: -big },
          { dx: big },
          { dy: big },
          { zoomBy: 100 },
          { dx: -big, dy: -big },
          { dx: big, dy: big },
          { zoomBy: 0.5 },
          { dx: big / 3 },
          { zoomBy: 0.001 },
          { dx: -big, dy: big },
          { zoomBy: 1.25 },
          { dx: big, dy: -big },
        ];
        for (const move of moves) {
          state = moveCrop(state, move, source, target);
          expectInside(state, source, target);
        }
      }
    }
  });

  it('TC-R1-15-60 (crop math) the zoom goes from 1 to 1 source pixel for 1 target pixel', () => {
    const source = { widthPx: 1000, heightPx: 1000 };
    const start = initialCrop(source, PHOTO);
    const most = moveCrop(start, { zoomBy: 1000 }, source, PHOTO);
    expect(area(most, source, PHOTO).w).toBeCloseTo(138, 6);
    expect(area(most, source, PHOTO).h).toBeCloseTo(177, 6);
    expect(moveCrop(most, { zoomBy: 0.0001 }, source, PHOTO).zoom).toBe(1);
    // A zoom keeps the middle of the crop area where it can.
    const zoomed = moveCrop(start, { zoomBy: 2 }, source, PHOTO);
    const before = area(start, source, PHOTO);
    const after = area(zoomed, source, PHOTO);
    expect(zoomed.x + after.w / 2).toBeCloseTo(start.x + before.w / 2, 6);
    expect(zoomed.y + after.h / 2).toBeCloseTo(start.y + before.h / 2, 6);
    // A source of the size of the target has no zoom and no move.
    const exact = initialCrop(PHOTO, PHOTO);
    expect(exact).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(moveCrop(exact, { dx: 5, dy: -5, zoomBy: 2 }, PHOTO, PHOTO)).toEqual(exact);
  });

  it('TC-R1-15-60 (crop math) a move changes only the place, in source pixels', () => {
    const source = { widthPx: 4000, heightPx: 1000 };
    const start = moveCrop(initialCrop(source, SIGNATURE), { zoomBy: 2 }, source, SIGNATURE);
    const moved = moveCrop(start, { dx: -40, dy: 10 }, source, SIGNATURE);
    expect(moved.zoom).toBe(start.zoom);
    expect(moved.x).toBeCloseTo(start.x - 40, 6);
    expect(moved.y).toBeCloseTo(start.y + 10, 6);
  });
});

describe('the rotation in the crop math (R1-60)', () => {
  const SOURCE = { widthPx: 1000, heightPx: 600 };

  // The crop area of the view is inside the source after the rotation of the view.
  function expectViewInside(view: CropView): void {
    const turned = rotatedSize(SOURCE, view.rotation);
    expectInside(view.crop, turned, PHOTO);
    expect([0, 90, 180, 270]).toContain(view.rotation);
  }

  it('TC-R1-60-28 the rotation in the crop math', () => {
    const start = initialView(SOURCE, PHOTO);
    expect(start).toEqual({ rotation: 0, crop: initialCrop(SOURCE, PHOTO) });
    // (a) Rotate right 1 time.
    const right = rotateView(start, 90, SOURCE, PHOTO);
    expect(right.rotation).toBe(90);
    const turned: PixelSize = rotatedSize(SOURCE, 90);
    expect(turned).toEqual({ widthPx: 600, heightPx: 1000 });
    const shown = cropArea(right.crop, turned, PHOTO);
    expect((shown.w / shown.h).toFixed(6)).toBe((138 / 177).toFixed(6));
    expect(right.crop.x).toBeGreaterThanOrEqual(0);
    expect(right.crop.y).toBeGreaterThanOrEqual(0);
    expect(right.crop.x + shown.w).toBeLessThanOrEqual(600);
    expect(right.crop.y + shown.h).toBeLessThanOrEqual(1000);
    expect(rotatedSize(SOURCE, 180)).toEqual(SOURCE);
    expect(rotatedSize(SOURCE, 270)).toEqual(turned);
    // (b) Rotate left 1 time.
    expect(rotateView(start, -90, SOURCE, PHOTO).rotation).toBe(270);
    // (c) Rotate right 4 times: the start state.
    let four = start;
    for (let i = 0; i < 4; i += 1) four = rotateView(four, 90, SOURCE, PHOTO);
    expect(four).toEqual(initialView(SOURCE, PHOTO));
    // (d) Rotate right, zoom in 3 times, rotate left: inside after each step.
    let view = rotateView(start, 90, SOURCE, PHOTO);
    expectViewInside(view);
    for (let i = 0; i < 3; i += 1) {
      view = {
        ...view,
        crop: moveCrop(view.crop, { zoomBy: 1.25 }, rotatedSize(SOURCE, view.rotation), PHOTO),
      };
      expectViewInside(view);
    }
    view = rotateView(view, -90, SOURCE, PHOTO);
    expectViewInside(view);
    expect(view).toEqual(start);
    // 12 rotations in a mixed order: the rotation is always 0, 90, 180 or 270.
    const order: (90 | -90)[] = [90, -90, -90, -90, 90, 90, -90, 90, 90, 90, 90, -90];
    let mixed = start;
    for (const by of order) {
      mixed = rotateView(mixed, by, SOURCE, PHOTO);
      expectViewInside(mixed);
    }
    expect(mixed.rotation).toBe(180);
  });

  it('TC-R1-60-28 (print size) 96 CSS px for each inch', () => {
    expect(cssPxOfCm(3.5)).toBeCloseTo(132.28, 2);
    expect(cssPxOfCm(4.5)).toBeCloseTo(170.08, 2);
    expect(cssPxOfCm(9.2)).toBeCloseTo(347.72, 2);
    expect(cssPxOfCm(2.4)).toBeCloseTo(90.71, 2);
    expect(PRINT_CM).toEqual({
      photo: { widthCm: 3.5, heightCm: 4.5 },
      signature: { widthCm: 9.2, heightCm: 2.4 },
    });
  });
});
