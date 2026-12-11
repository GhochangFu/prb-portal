// The JPEG encoder of the upload step (design §12.1). The canvas call is injected, so the
// function is pure. It never pads a file: a file below the minimum stops with too_small.

/** The qualities to try, from the best to the lowest. */
export const BROWSER_QUALITIES = [0.92, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5] as const;

export type EncodeResult =
  { ok: true; blob: Blob; quality: number } | { ok: false; code: 'too_small' | 'too_large' };

/** The first quality of the list whose blob size is from minBytes to maxBytes. A size below minBytes stops with too_small (no padding). */
export async function encodeWithinLimits(
  encode: (quality: number) => Promise<Blob>,
  limits: { minBytes: number; maxBytes: number },
): Promise<EncodeResult> {
  for (const quality of BROWSER_QUALITIES) {
    const blob = await encode(quality);
    // A lower quality gives a smaller file, so a file below the minimum cannot grow.
    if (blob.size < limits.minBytes) return { ok: false, code: 'too_small' };
    if (blob.size <= limits.maxBytes) return { ok: true, blob, quality };
  }
  return { ok: false, code: 'too_large' };
}
