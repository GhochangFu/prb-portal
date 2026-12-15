// The turned source of the crop dialog (R1-60, L8): a rotation is a new source, so the R1-15 crop
// math and drawCrop stay as they are. A browser module: it makes a canvas.
import type { CropSource } from './CropDialog';
import { rotatedSize, type Rotation } from './crop-math';

/** Rotation 0: the source. Else a canvas of rotatedSize with the source drawn turned to the right by `rotation` degrees. */
export function rotatedSourceOf(
  source: CanvasImageSource & CropSource,
  rotation: Rotation,
): CanvasImageSource & CropSource {
  if (rotation === 0) return source;
  const size = rotatedSize({ widthPx: source.width, heightPx: source.height }, rotation);
  const canvas = document.createElement('canvas');
  canvas.width = size.widthPx;
  canvas.height = size.heightPx;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no_canvas');
  // Turn about the middle of the new canvas, then draw the source with its middle there (the
  // source size is the turned size turned back).
  context.translate(size.widthPx / 2, size.heightPx / 2);
  context.rotate((rotation * Math.PI) / 180);
  const { widthPx, heightPx } = rotatedSize(size, rotation);
  context.drawImage(source, -widthPx / 2, -heightPx / 2);
  return canvas;
}
