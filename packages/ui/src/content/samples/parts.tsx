// The shared parts of the 4 sample illustrations (R1-60, revamp design §8.8). The frame, the cross
// mark with its disc and the labels take their colours from the theme through the CSS classes
// (additions.css). The picture inside a frame (the ground, the figure, the paper and the ink) uses
// fixed neutral greys: a dark background stays dark in each theme. No person and no photograph:
// the figure is a flat drawing.
import { useId, type ReactElement, type ReactNode } from 'react';
import { t, type Lang, type MessageKey } from '../../text/i18n.js';

/** The root `svg` of a sample: `role="img"`, named by its `title` (WCAG 1.1.1). */
export function SampleSvg(props: {
  lang: Lang;
  alt: MessageKey;
  width: number;
  height: number;
  children: (id: string) => ReactNode;
}): ReactElement {
  const { lang, alt, width, height, children } = props;
  const id = useId();
  const titleId = `${id}-title`;
  return (
    <svg
      className="rb-sample"
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      width={width}
      height={height}
      role="img"
      aria-labelledby={titleId}
    >
      <title id={titleId}>{t(lang, alt)}</title>
      {children(id)}
    </svg>
  );
}

/** A frame: a rectangle with the surface colour and the strong line colour of the theme. */
export function Frame(props: { x: number; y: number; width: number; height: number }) {
  return <rect className="rb-sample-frame" {...props} />;
}

/** A red cross on a disc of the surface colour, centred on (x, y). */
export function Mark({ x, y }: { x: number; y: number }): ReactElement {
  return (
    <g className="rb-sample-mark" transform={`translate(${String(x)} ${String(y)})`}>
      <circle className="rb-sample-markground" r={10} />
      <path className="rb-sample-cross" d="M-4.5 -4.5L4.5 4.5M4.5 -4.5L-4.5 4.5" />
    </g>
  );
}

/** The 1-line label under a small frame. */
export function Label(props: { x: number; y: number; children: string }): ReactElement {
  return (
    <text className="rb-sample-label" x={props.x} y={props.y} textAnchor="middle" fontSize={12}>
      {props.children}
    </text>
  );
}

// ---- The photo: a 138 x 177 picture ----

export type PhotoMistake = 'cap' | 'darkGlasses' | 'sideFace' | 'darkBackground';

const GROUND_LIGHT = '#e6ebef';
const GROUND_DARK = '#353e46';
const SKIN = '#c3cbd1';
const SKIN_SHADE = '#a9b3ba';
const HAIR = '#4b555e';
const SHIRT = '#66737e';
const COLLAR = '#eef1f3';
const FEATURE = '#2e3841';
const CAP = '#2f6d8f';
const CAP_BRIM = '#25576f';
const GLASSES = '#161b20';

/** The shoulders, the neck and the collar: the same in each picture. */
function Body(): ReactElement {
  return (
    <>
      <path d="M58 98V124Q69 133 80 124V98Z" fill={SKIN_SHADE} />
      <path d="M12 173C14 143 31 128 57 121L69 135L81 121C107 128 124 143 126 173Z" fill={SHIRT} />
      <path d="M57 121L69 135L81 121L77 119L69 129L61 119Z" fill={COLLAR} />
    </>
  );
}

/** The head facing forward, with the hair, the ears and the face. */
function FrontHead({ glasses }: { glasses: boolean }): ReactElement {
  return (
    <>
      <ellipse cx={41} cy={73} rx={5} ry={8} fill={SKIN_SHADE} />
      <ellipse cx={97} cy={73} rx={5} ry={8} fill={SKIN_SHADE} />
      <ellipse cx={69} cy={70} rx={28} ry={35} fill={SKIN} />
      <path
        d="M41 68C39 44 53 33 69 33C86 33 100 44 97 68C93 56 85 48 70 47C56 47 46 55 41 68Z"
        fill={HAIR}
      />
      {glasses ? (
        <g fill={GLASSES}>
          <rect x={47} y={63} width={19} height={14} rx={5} />
          <rect x={72} y={63} width={19} height={14} rx={5} />
          <path d="M66 67H72V70H66Z" />
        </g>
      ) : (
        <g fill={FEATURE}>
          <circle cx={58} cy={70} r={2.8} />
          <circle cx={80} cy={70} r={2.8} />
          <path d="M52 62Q58 59 63 61V63Q58 61.5 52 64ZM86 62Q80 59 75 61V63Q80 61.5 86 64Z" />
        </g>
      )}
      <path
        d="M69 74Q72 82 66 83M61 93Q69 98 77 93"
        fill="none"
        stroke={FEATURE}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

/** The head turned to the side: the profile looks to the right. */
function SideHead(): ReactElement {
  return (
    <>
      <path
        d="M68 34C84 34 94 46 94 60C94 64 95 66 97 70L101 78C102 80 100 82 96 82C96 85 97 87 95 88C97 90 96 92 94 93C93 98 90 102 84 104C78 106 70 106 64 104C50 100 42 86 42 68C42 48 52 34 68 34Z"
        fill={SKIN}
      />
      <path
        d="M42 72C38 46 52 31 70 31C86 31 96 42 94 56C88 50 80 47 72 48C66 52 62 60 62 70C56 73 48 74 42 72Z"
        fill={HAIR}
      />
      <ellipse cx={67} cy={75} rx={5} ry={8} fill={SKIN_SHADE} />
      <circle cx={87} cy={69} r={2.6} fill={FEATURE} />
      <path
        d="M82 61Q87 59 92 61M89 91H94"
        fill="none"
        stroke={FEATURE}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </>
  );
}

/** A cap with a brim over the hair. */
function Cap(): ReactElement {
  return (
    <>
      <path d="M39 58C38 34 52 23 69 23C86 23 100 34 99 58Z" fill={CAP} />
      <ellipse cx={69} cy={58} rx={37} ry={6} fill={CAP_BRIM} />
      <circle cx={69} cy={24} r={3} fill={CAP_BRIM} />
    </>
  );
}

/**
 * The picture of a photo in the 138 x 177 frame, with one mistake or none. The ground leaves a
 * gap of 2 units inside the frame line.
 */
export function PhotoPicture({ mistake }: { mistake?: PhotoMistake | undefined }): ReactElement {
  return (
    <>
      <rect
        x={4}
        y={4}
        width={130}
        height={169}
        fill={mistake === 'darkBackground' ? GROUND_DARK : GROUND_LIGHT}
      />
      <Body />
      {mistake === 'sideFace' ? <SideHead /> : <FrontHead glasses={mistake === 'darkGlasses'} />}
      {mistake === 'cap' ? <Cap /> : null}
    </>
  );
}

// ---- The signature: a 350 x 90 picture ----

const PAPER = '#fdfdfb';
const INK = '#1f3350';

/** "A" with its cross bar, in longhand. */
const LETTER_A = 'M78 60C88 46 100 26 110 12C112 28 116 46 122 58M90 41C100 38 110 37 120 39';
/** "bc", joined to the "A". */
const LETTERS_BC =
  'M122 58C124 61 128 61 132 56C138 44 142 24 140 16C138 10 132 12 132 20C132 34 133 48 134 60C140 62 150 58 151 51C152 45 146 44 142 48C140 51 145 52 150 50C156 48 162 46 170 46C166 43 158 46 158 54C158 61 167 62 177 56C181 54 184 52 186 50';
/** "D". */
const LETTER_D =
  'M214 16C212 30 210 46 208 60C224 64 250 56 254 38C257 22 240 10 220 12C210 13 202 18 200 24';
/** "ef", joined, with the long tail of the "f" under the line. */
const LETTERS_EF =
  'M258 52C266 50 274 46 272 41C270 36 260 38 259 48C258 57 266 62 276 56C282 50 288 34 292 20C295 10 290 6 286 12C282 20 284 44 285 60C286 74 284 82 280 80C276 78 278 66 290 56C294 54 300 52 306 50';

/** The full signature `Abc Def` as 1 path with a stroke and no fill. */
export const SIGNATURE = [LETTER_A, LETTERS_BC, LETTER_D, LETTERS_EF].join('');

/** The paper of a signature in the 350 x 90 frame. */
export function Paper(): ReactElement {
  return <rect x={4} y={4} width={342} height={82} fill={PAPER} />;
}

/** A stroke of ink: no fill, round ends. */
export function Ink(props: { d: string; dx?: number; dy?: number }): ReactElement {
  const { d, dx = 0, dy = 0 } = props;
  return (
    <path
      d={d}
      transform={dx === 0 && dy === 0 ? undefined : `translate(${String(dx)} ${String(dy)})`}
      fill="none"
      stroke={INK}
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

/** The initials `A. D.` only. */
export function Initials(): ReactElement {
  return (
    <>
      <Ink d={LETTER_A} />
      <circle cx={130} cy={58} r={2.6} fill={INK} />
      <Ink d={LETTER_D} dx={-60} />
      <circle cx={202} cy={58} r={2.6} fill={INK} />
    </>
  );
}
