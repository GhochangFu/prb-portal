// The math of the crop dialog (R1-15, design §12.1). The crop area has the shape of the target
// (the pixel size of the slot) and stays inside the source picture. Pure: no browser call.

/** The top left of the crop area in source pixels, and the zoom (1: the largest area). */
export interface CropState {
  x: number;
  y: number;
  zoom: number;
}

export interface PixelSize {
  widthPx: number;
  heightPx: number;
}

/** The largest area with the shape of the target inside the source. */
function fullArea(source: PixelSize, target: PixelSize): { w: number; h: number } {
  const ratio = target.widthPx / target.heightPx;
  const w = Math.min(source.widthPx, source.heightPx * ratio);
  return { w, h: w / ratio };
}

/** The highest zoom: 1 source pixel is 1 target pixel. A source that is too small has zoom 1 only. */
export function maxZoom(source: PixelSize, target: PixelSize): number {
  return Math.max(1, fullArea(source, target).w / target.widthPx);
}

/** The size of the crop area in source pixels at the zoom of the state. */
export function cropArea(
  state: CropState,
  source: PixelSize,
  target: PixelSize,
): { w: number; h: number } {
  const full = fullArea(source, target);
  return { w: full.w / state.zoom, h: full.h / state.zoom };
}

function clamp(value: number, lowest: number, highest: number): number {
  return Math.min(Math.max(value, lowest), highest);
}

/** The largest crop area in the middle of the source. */
export function initialCrop(source: PixelSize, target: PixelSize): CropState {
  const { w, h } = fullArea(source, target);
  return { x: (source.widthPx - w) / 2, y: (source.heightPx - h) / 2, zoom: 1 };
}

/**
 * Keeps the crop area inside the source. zoom from 1 (the largest area) to the zoom at which 1
 * source pixel is 1 target pixel. zoomBy multiplies the zoom and keeps the middle of the area
 * where it can; dx and dy move the area in source pixels.
 */
export function moveCrop(
  state: CropState,
  change: { dx?: number; dy?: number; zoomBy?: number },
  source: PixelSize,
  target: PixelSize,
): CropState {
  const before = cropArea(state, source, target);
  const zoom = clamp(state.zoom * (change.zoomBy ?? 1), 1, maxZoom(source, target));
  const after = cropArea({ ...state, zoom }, source, target);
  const x = state.x + (before.w - after.w) / 2 + (change.dx ?? 0);
  const y = state.y + (before.h - after.h) / 2 + (change.dy ?? 0);
  return {
    x: clamp(x, 0, Math.max(0, source.widthPx - after.w)),
    y: clamp(y, 0, Math.max(0, source.heightPx - after.h)),
    zoom,
  };
}

/** The turn of the source to the right, in degrees (R1-60, revamp §8.5). */
export type Rotation = 0 | 90 | 180 | 270;

/** The state of the crop dialog: the turn of the source and the crop of the turned source. */
export interface CropView {
  rotation: Rotation;
  crop: CropState;
}

/** The size of the source after the rotation (90 and 270 change width and height). */
export function rotatedSize(source: PixelSize, rotation: Rotation): PixelSize {
  return rotation === 90 || rotation === 270
    ? { widthPx: source.heightPx, heightPx: source.widthPx }
    : { widthPx: source.widthPx, heightPx: source.heightPx };
}

/** Rotation 0 and initialCrop(source, target). */
export function initialView(source: PixelSize, target: PixelSize): CropView {
  return { rotation: 0, crop: initialCrop(source, target) };
}

/**
 * by 90: to the right; by -90: to the left. The crop is initialCrop of the rotated size (P11):
 * the zoom and the place are not kept, so 4 turns give exactly the start view.
 */
export function rotateView(
  view: CropView,
  by: 90 | -90,
  source: PixelSize,
  target: PixelSize,
): CropView {
  const rotation = ((view.rotation + by + 360) % 360) as Rotation;
  return { rotation, crop: initialCrop(rotatedSize(source, rotation), target) };
}
