// The gallery fixtures of the 4 sample illustrations (R1-60 P22): 1 sample in each, in the portal
// scope (`portal: true`). The gallery shows them in English and Bengali and in the 3 themes
// (TC-R1-60-60).
import { SamplePhotoCorrect } from '../content/samples/SamplePhotoCorrect.js';
import { SamplePhotoMistakes } from '../content/samples/SamplePhotoMistakes.js';
import { SampleSignatureCorrect } from '../content/samples/SampleSignatureCorrect.js';
import { SampleSignatureWrong } from '../content/samples/SampleSignatureWrong.js';
import type { FixtureMap } from './types.js';

export const sampleFixtures: FixtureMap = {
  'sample-photo-correct': {
    portal: true,
    render: ({ lang }) => (
      <div>
        <SamplePhotoCorrect lang={lang} />
      </div>
    ),
  },
  'sample-photo-mistakes': {
    portal: true,
    render: ({ lang }) => (
      <div>
        <SamplePhotoMistakes lang={lang} />
      </div>
    ),
  },
  'sample-signature-correct': {
    portal: true,
    render: ({ lang }) => (
      <div>
        <SampleSignatureCorrect lang={lang} />
      </div>
    ),
  },
  'sample-signature-wrong': {
    portal: true,
    render: ({ lang }) => (
      <div>
        <SampleSignatureWrong lang={lang} />
      </div>
    ),
  },
};
