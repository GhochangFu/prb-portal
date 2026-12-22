// The gallery fixtures of the primitives (Task 3): button, icon, motion, fonts-sample.
import { Button } from '../primitives/Button.js';
import { Icon, ICON_NAMES } from '../primitives/Icon.js';
import { Identifier } from '../primitives/Identifier.js';
import { formatMoney } from '../text/format.js';
import type { FixtureMap } from './types.js';
import { S } from './sample.js';

const VARIANTS = ['primary', 'secondary', 'tertiary', 'danger'] as const;

export const primitiveFixtures: FixtureMap = {
  button: {
    render: () => (
      <div className="rb-stack">
        <div className="rb-actions">
          <Button variant="primary">Save and continue</Button>
          <Button variant="secondary">Back</Button>
          <Button variant="tertiary">Save as draft</Button>
          {/* The danger style has no use in release 1 (owner decision 3, question Q5). */}
          <Button variant="danger">Remove</Button>
        </div>
        <div className="rb-actions">
          <Button variant="secondary" size="sm">
            Log in
          </Button>
          <Button variant="primary" href="/apply" icon="pen">
            Apply now
          </Button>
          <Button variant="primary" busy busyLabel="Submitting…">
            Submit application
          </Button>
        </div>
      </div>
    ),
  },
  // Each variant as a button, and each variant disabled (R1-96).
  buttons: {
    render: () => (
      <div className="rb-stack">
        <div className="rb-actions">
          {VARIANTS.map((variant) => (
            <Button key={variant} variant={variant}>
              {variant}
            </Button>
          ))}
        </div>
        <div className="rb-actions">
          {VARIANTS.map((variant) => (
            <Button key={variant} variant={variant} disabled>
              {`${variant} disabled`}
            </Button>
          ))}
        </div>
      </div>
    ),
  },
  icon: {
    render: () => (
      <ul>
        {ICON_NAMES.map((name) => (
          <li key={name}>
            <Icon name={name} /> {name}
          </li>
        ))}
      </ul>
    ),
  },
  motion: {
    render: () => (
      <div className="rb-stack">
        <div className="rb-actions">
          <Button variant="primary" busy busyLabel="Submitting…">
            Submit application
          </Button>
        </div>
        <div className="rb-stack" aria-hidden="true">
          <span className="rb-skeleton rb-sk-w" />
          <span className="rb-skeleton rb-sk-w" />
          <span className="rb-skeleton rb-sk-w" />
        </div>
        <div className="rb-actions">
          <Button variant="primary">Save and continue</Button>
        </div>
      </div>
    ),
  },
  'fonts-sample': {
    // The 6 texts of TC-R1-38-10. The gallery sets lang="bn" on the page with ?lang=bn.
    render: () => (
      <div className="rb-stack">
        <p data-testid="name-bn">{S.candidate.nameBn}</p>
        <p data-testid="conjunct">ক্ষ</p>
        <p data-testid="money-bn">{formatMoney(S.fee, 'bn')}</p>
        <p>
          <label className="rb-label" htmlFor="fonts-sample-mobile" data-testid="label-bn">
            মোবাইল নম্বর
          </label>
          <input className="rb-input" id="fonts-sample-mobile" type="tel" autoComplete="tel" />
        </p>
        <p data-testid="name-mixed">Ananya মণ্ডল</p>
        <p data-testid="identifier">
          <Identifier>{S.registrationNumber}</Identifier>
        </p>
      </div>
    ),
  },
};
