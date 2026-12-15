// Sample 2 of revamp design §8.8: 4 wrong photos in 2 rows of 2 small frames (half of 138 x 177).
// Each frame has a red cross on its top-right corner and a 1-line label under it.
import type { ReactElement } from 'react';
import { t, type Lang } from '../../text/i18n.js';
import { Frame, Label, Mark, PhotoPicture, type PhotoMistake, SampleSvg } from './parts.js';

const MISTAKES: readonly PhotoMistake[] = ['cap', 'darkGlasses', 'sideFace', 'darkBackground'];

/** The width of a cell, the size of a small frame and the height of a row. */
const CELL = 112;
const FRAME_W = 69;
const FRAME_H = 88.5;
const ROW = 128;

export function SamplePhotoMistakes({ lang }: { lang: Lang }): ReactElement {
  return (
    <SampleSvg lang={lang} alt="sample.photoMistakes.alt" width={CELL * 2} height={ROW * 2}>
      {() =>
        MISTAKES.map((mistake, index) => {
          const cell = (index % 2) * CELL;
          const x = cell + (CELL - FRAME_W) / 2;
          const y = 12 + Math.floor(index / 2) * ROW;
          return (
            <g key={mistake} data-mistake={mistake}>
              <Frame x={x} y={y} width={FRAME_W} height={FRAME_H} />
              <g transform={`translate(${String(x)} ${String(y)}) scale(0.5)`}>
                <PhotoPicture mistake={mistake} />
              </g>
              <Mark x={x + FRAME_W} y={y} />
              <Label x={cell + CELL / 2} y={y + FRAME_H + 17}>
                {t(lang, `sample.label.${mistake}`)}
              </Label>
            </g>
          );
        })
      }
    </SampleSvg>
  );
}
