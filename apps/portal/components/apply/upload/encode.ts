// The JPEG encoder of the upload step (design §12.1). The canvas call is injected, so the
// function is pure. It never pads a file: a file below the minimum at the best quality stops with
// too_small.

/** The qualities to try, from the best to the lowest. */
export const BROWSER_QUALITIES = [0.92, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5] as const;
/** The quality to try when the first one gives a file below the minimum. */
export const BROWSER_TOP_QUALITY = 1;

export type EncodeResult =
  { ok: true; blob: Blob; quality: number } | { ok: false; code: 'too_small' | 'too_large' };

/** The first quality of the list whose blob size is from minBytes to maxBytes. When the first blob is below minBytes, quality 1.0 is tried; a size below minBytes then stops with too_small (no padding). */
export async function encodeWithinLimits(
  encode: (quality: number) => Promise<Blob>,
  limits: { minBytes: number; maxBytes: number },
): Promise<EncodeResult> {
  for (const [index, quality] of BROWSER_QUALITIES.entries()) {
    const blob = await encode(quality);
    if (blob.size < limits.minBytes) {
      // A lower quality gives a smaller file, so only a higher quality can reach the minimum.
      if (index === 0) {
        const top = await encode(BROWSER_TOP_QUALITY);
        if (top.size >= limits.minBytes && top.size <= limits.maxBytes) {
          return { ok: true, blob: top, quality: BROWSER_TOP_QUALITY };
        }
      }
      return { ok: false, code: 'too_small' };
    }
    if (blob.size <= limits.maxBytes) return { ok: true, blob, quality };
  }
  return { ok: false, code: 'too_large' };
}
