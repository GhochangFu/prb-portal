// Sample 1 of revamp design §8.8: a correct photo. Head and shoulders, face forward, plain light
// background, inside the 138 x 177 frame. No cross mark.
import type { ReactElement } from 'react';
import type { Lang } from '../../text/i18n.js';
import { Frame, PhotoPicture, SampleSvg } from './parts.js';

export function SamplePhotoCorrect({ lang }: { lang: Lang }): ReactElement {
  return (
    <SampleSvg lang={lang} alt="sample.photoCorrect.alt" width={138} height={177}>
      {() => (
        <>
          <Frame x={1} y={1} width={136} height={175} />
          <PhotoPicture />
        </>
      )}
    </SampleSvg>
  );
}
