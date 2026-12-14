// @vitest-environment jsdom
// R1-58: the new components log no candidate value (owner rule "Never log a candidate value").
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TextField } from '../src/form/TextField.js';
import { ADDR, LA, S, TEST_SETTINGS } from '../src/fixtures/sample.js';
import {
  ApplicationStrip,
  FieldGrid,
  FieldGridItem,
  GroupHeading,
  HorizontalStepper,
  ReadOnlyField,
  SideColumn,
  StepCard,
  WorkspaceLayout,
} from '../src/layout/index.js';
import { PortalShell } from '../src/shell/index.js';
import type { SiteSettings } from '../src/text/index.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SETTINGS: SiteSettings = {
  address: ADDR,
  addressBn: ADDR,
  helpline: TEST_SETTINGS.helpline,
  hours: '',
  email: TEST_SETTINGS.email,
};

const METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;

const HELP = {
  information: '/information',
  howToApply: '/how-to-apply',
  faq: '/faq',
  query: '/query',
};

describe('layout-A components and console output (R1-58)', () => {
  it('TC-R1-58-46 the new components log no candidate value', () => {
    const spies = METHODS.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const steps = LA.steps.map((name, index) => ({
      name: name.en,
      state: index === 0 ? ('completed' as const) : ('notStarted' as const),
      current: index === 1,
      href: index === 0 ? LA.stepHref : undefined,
    }));
    render(
      <PortalShell
        lang="en"
        path="/dashboard"
        display={{ theme: 'light', textSize: 100 }}
        settings={SETTINGS}
        lastUpdated="2026-12-07"
        user={{ name: S.candidate.name, registrationNo: S.registrationNumber }}
        currentNav="dashboard"
      >
        <h1>Apply</h1>
        <ApplicationStrip
          lang="en"
          advtNo={LA.strip.advtNo}
          category={LA.strip.category.en}
          fee={LA.strip.fee}
          lastDate={LA.strip.lastDate}
        />
        <HorizontalStepper lang="en" steps={steps} />
        <WorkspaceLayout side={<SideColumn lang="en" eligibility={LA.eligibility} help={HELP} />}>
          <StepCard
            lang="en"
            id="sc"
            title="Service"
            step={2}
            total={5}
            draftSavedAt={LA.draftSavedAt}
            onSaveDraft={() => {}}
          >
            <GroupHeading lang="en" title="Advertisement" editHref="/profile" />
            <FieldGrid>
              <FieldGridItem span={1}>
                <TextField id="f-name" label="Name" lang="en" defaultValue="Ananya Mondal" />
              </FieldGridItem>
              <FieldGridItem span={2}>
                <ReadOnlyField lang="en" label="Name" value="Ananya Mondal" />
              </FieldGridItem>
            </FieldGrid>
          </StepCard>
        </WorkspaceLayout>
      </PortalShell>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'All steps' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    for (const [index, spy] of spies.entries()) {
      expect(spy.mock.calls, METHODS[index]).toEqual([]);
    }
  });
});
