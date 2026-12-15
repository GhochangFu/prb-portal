// Sample 3 of revamp design §8.8: a correct signature. "Abc Def" in a longhand style (1 path, no
// font), inside the 350 x 90 frame. No cross mark.
import type { ReactElement } from 'react';
import type { Lang } from '../../text/i18n.js';
import { Frame, Ink, Paper, SampleSvg, SIGNATURE } from './parts.js';

export function SampleSignatureCorrect({ lang }: { lang: Lang }): ReactElement {
  return (
    <SampleSvg lang={lang} alt="sample.signatureCorrect.alt" width={350} height={90}>
      {() => (
        <>
          <Frame x={1} y={1} width={348} height={88} />
          <Paper />
          <Ink d={SIGNATURE} dx={-14} />
        </>
      )}
    </SampleSvg>
  );
}
