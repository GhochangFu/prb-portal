'use client';
// 1 picture of the guide with a mark on each field and the pointer (R1-144). The marks are an SVG with
// the coordinates of the picture, so they stay on the fields at each width. The Content-Security-Policy
// refuses a style attribute in the HTML. Thus each place is an SVG attribute, and the script moves the
// pointer with the attribute `transform`.
import { type ReactElement, useEffect, useRef } from 'react';
import type { ViewShot, ViewText } from '../../lib/guide-view';

type Box = NonNullable<ViewShot['boxes'][number]>;

const MOVE_MS = 700;
/** After the move, a ring shows the press on the field. */
const PRESS_MS = 500;

/** The end of the pointer in the box: on the text of a wide field, and in the middle of a small one. */
function targetOf({ x, y, w, h }: Box, unit: number): readonly [number, number] {
  return [x + Math.min(w / 2, unit * 12), y + h * 0.6];
}

const translate = (x: number, y: number): string => `translate(${x.toFixed(1)} ${y.toFixed(1)})`;

function Pointer({ box, unit }: { box: Box; unit: number }): ReactElement {
  const ref = useRef<SVGGElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const place = useRef<readonly [number, number] | null>(null);
  const [x, y] = targetOf(box, unit);
  useEffect(() => {
    const from = place.current ?? [x, y + unit * 6];
    let frame = 0;
    let start: number | null = null;
    const draw = (now: number): void => {
      start ??= now;
      const part = Math.min((now - start) / MOVE_MS, 1);
      // Slow at the start and at the end.
      const eased = part * part * (3 - 2 * part);
      place.current = [from[0] + (x - from[0]) * eased, from[1] + (y - from[1]) * eased];
      ref.current?.setAttribute('transform', translate(...place.current));
      const press = Math.min(Math.max((now - start - MOVE_MS) / PRESS_MS, 0), 1);
      ring.current?.setAttribute('r', (unit * 2 * press).toFixed(1));
      ring.current?.setAttribute('opacity', (0.6 * (1 - press)).toFixed(2));
      if (press < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [x, y, unit]);
  return (
    <g className="rb-guide-pointer" ref={ref}>
      <circle ref={ring} />
      {/* An arrow with its end at 0,0. */}
      <path
        transform={`scale(${String(unit / 10)})`}
        d="M0 0 L0 26 L6.2 20.4 L10.4 30 L15 28 L10.8 18.6 L19 18.6 Z"
      />
    </g>
  );
}

export function Shot({
  shot,
  alt,
  altBefore,
  numbers,
  marked,
  pointer,
}: {
  shot: ViewShot;
  alt: ViewText;
  altBefore: string;
  numbers: readonly string[];
  /** The marked field. `null`: each mark is the same. */
  marked: number | null;
  pointer: boolean;
}): ReactElement {
  const { screen, src, width, height, boxes } = shot;
  // The size of the numbers and of the pointer: the page shows the 2 pictures at different scales.
  const unit = width / (screen === 'phone' ? 36 : 60);
  const box = marked === null ? null : (boxes[marked] ?? null);
  return (
    <div className={screen === 'both' ? 'rb-guide-shot' : `rb-guide-shot rb-guide-${screen}`}>
      <img
        src={src}
        width={width}
        height={height}
        alt={`${altBefore} ${alt.text}`}
        loading="lazy"
        decoding="async"
      />
      <svg
        className={marked === null ? 'rb-guide-marks' : 'rb-guide-marks rb-guide-playing'}
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        aria-hidden="true"
      >
        {boxes.map((place, index) =>
          place === null ? null : (
            <g key={index} className={marked === index ? 'rb-guide-marked' : undefined}>
              <rect x={place.x} y={place.y} width={place.w} height={place.h} rx={unit / 3} />
              <circle cx={place.x + place.w} cy={place.y} r={unit * 0.9} />
              <text x={place.x + place.w} y={place.y} fontSize={unit * 1.1}>
                {numbers[index]}
              </text>
            </g>
          ),
        )}
        {pointer && box !== null ? <Pointer box={box} unit={unit} /> : null}
      </svg>
    </div>
  );
}
