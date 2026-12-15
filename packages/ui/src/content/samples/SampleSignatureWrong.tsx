// Sample 4 of revamp design §8.8: 2 wrong signatures in small frames (0.6 of 350 x 90), one over
// the other: initials only, and a signature with the tails cut by the bottom edge. Each frame has a
// red cross on its top-right corner and a 1-line label under it.
import type { ReactElement } from 'react';
import { t, type Lang } from '../../text/i18n.js';
import { Frame, Initials, Ink, Label, Mark, Paper, SampleSvg, SIGNATURE } from './parts.js';

const SCALE = 0.6;
const FRAME_W = 350 * SCALE;
const FRAME_H = 90 * SCALE;
const X = 8;
const ROW = 86;

export function SampleSignatureWrong({ lang }: { lang: Lang }): ReactElement {
  return (
    <SampleSvg lang={lang} alt="sample.signatureWrong.alt" width={230} height={ROW * 2 + 6}>
      {(id) => {
        const clip = `${id}-clip`;
        return (
          <>
            <defs>
              <clipPath id={clip}>
                <rect x={4} y={4} width={342} height={82} />
              </clipPath>
            </defs>
            {(['initials', 'tailsCut'] as const).map((mistake, index) => {
              const y = 12 + index * ROW;
              return (
                <g key={mistake} data-mistake={mistake}>
                  <Frame x={X} y={y} width={FRAME_W} height={FRAME_H} />
                  <g transform={`translate(${String(X)} ${String(y)}) scale(${String(SCALE)})`}>
                    <Paper />
                    {mistake === 'initials' ? (
                      <Initials />
                    ) : (
                      <g clipPath={`url(#${clip})`}>
                        <Ink d={SIGNATURE} dy={30} />
                      </g>
                    )}
                  </g>
                  <Mark x={X + FRAME_W} y={y} />
                  <Label x={X + FRAME_W / 2} y={y + FRAME_H + 17}>
                    {t(lang, `sample.label.${mistake}`)}
                  </Label>
                </g>
              );
            })}
          </>
        );
      }}
    </SampleSvg>
  );
}
