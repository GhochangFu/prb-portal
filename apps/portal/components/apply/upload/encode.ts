// The JPEG encoder of the upload step (design §12.1). The canvas call is injected, so the
// function is pure. It never pads a file: a file below the minimum at the best quality stops with
// too_small.

/** The qualities to try, from the best to the lowest. */
export const BROWSER_QUALITIES = [
  0.92, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3,
] as const;
/** The quality to try when the first one gives a file below the minimum. */
export const BROWSER_TOP_QUALITY = 1;
/** The steps of the search between a quality above the maximum and the next one below the minimum. */
export const BISECT_STEPS = 5;

export type EncodeResult =
  { ok: true; blob: Blob; quality: number } | { ok: false; code: 'too_small' | 'too_large' };

type Limits = { minBytes: number; maxBytes: number };

// The search between a quality whose blob is above the maximum (high) and a lower one whose blob
// is below the minimum (low): the middle quality, a few steps. A size of the range ends it.
async function bisect(
  encode: (quality: number) => Promise<Blob>,
  limits: Limits,
  range: { low: number; high: number },
): Promise<EncodeResult> {
  let { low, high } = range;
  for (let step = 0; step < BISECT_STEPS; step += 1) {
    const quality = (low + high) / 2;
    const blob = await encode(quality);
    if (blob.size < limits.minBytes) low = quality;
    else if (blob.size > limits.maxBytes) high = quality;
    else return { ok: true, blob, quality };
  }
  return { ok: false, code: 'too_small' };
}

/**
 * The first quality of the list whose blob size is from minBytes to maxBytes. When the first blob
 * is below minBytes, quality 1.0 is tried. When a quality gives a blob above maxBytes and the next
 * one (or 0.92 after 1.0) a blob below minBytes, the qualities between them are searched (bisect)
 * before too_small. No padding.
 */
export async function encodeWithinLimits(
  encode: (quality: number) => Promise<Blob>,
  limits: Limits,
): Promise<EncodeResult> {
  let above: number | undefined;
  for (const [index, quality] of BROWSER_QUALITIES.entries()) {
    const blob = await encode(quality);
    if (blob.size < limits.minBytes) {
      // A lower quality gives a smaller file, so only a higher quality can reach the minimum.
      if (index === 0) {
        const top = await encode(BROWSER_TOP_QUALITY);
        if (top.size >= limits.minBytes && top.size <= limits.maxBytes) {
          return { ok: true, blob: top, quality: BROWSER_TOP_QUALITY };
        }
        if (top.size > limits.maxBytes) {
          return bisect(encode, limits, { low: quality, high: BROWSER_TOP_QUALITY });
        }
        return { ok: false, code: 'too_small' };
      }
      return above === undefined
        ? { ok: false, code: 'too_small' }
        : bisect(encode, limits, { low: quality, high: above });
    }
    if (blob.size <= limits.maxBytes) return { ok: true, blob, quality };
    above = quality;
  }
  return { ok: false, code: 'too_large' };
}
