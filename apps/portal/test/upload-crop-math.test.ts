// The math of the crop dialog (R1-15, design §12.1): the crop area keeps the shape of the target,
// stays inside the source at each edge and each zoom, and zooms from the largest area to 1 source
// pixel for 1 target pixel.
import { describe, expect, it } from 'vitest';
import { initialCrop, moveCrop, type CropState } from '../components/apply/upload/crop-math.js';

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
