// The gallery fixtures of the portal shell (Task 4). The query `theme` and `size` set the pressed
// display buttons; `signedIn=1` gives the user of S; `helpline=long|empty` sets the helpline.
import type { ReactElement, ReactNode } from 'react';
import { Button } from '../primitives/Button.js';
import { PortalFooter } from '../shell/PortalFooter.js';
import { PortalHeader, type PortalUser } from '../shell/PortalHeader.js';
import { PortalShell } from '../shell/PortalShell.js';
import { UtilityBar } from '../shell/UtilityBar.js';
import { parseDisplaySettings, TEXT_SIZE_COOKIE, THEME_COOKIE } from '../text/display.js';
import type { Lang } from '../text/i18n.js';
import { loadSiteSettings, type SiteSettings } from '../text/site-settings.js';
import { S, TEST_SETTINGS } from './sample.js';
import { MenuButtonHost } from './shell-menu.js';
import type { FixtureMap, FixtureQuery } from './types.js';

/** A helpline of 200 characters (TC-R1-38-23 (c), TC-R1-38-76). */
const LONG_HELPLINE = `TEST-HELPLINE-${'9'.repeat(186)}`;

function settingsOf(params: FixtureQuery['params']): SiteSettings {
  const helpline =
    params.helpline === 'long'
      ? LONG_HELPLINE
      : params.helpline === 'empty'
        ? ''
        : TEST_SETTINGS.helpline;
  return { ...loadSiteSettings(), helpline, email: TEST_SETTINGS.email };
}

function displayOf(params: FixtureQuery['params']) {
  return parseDisplaySettings({ [THEME_COOKIE]: params.theme, [TEXT_SIZE_COOKIE]: params.size });
}

function homePath(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '/';
}

function userOf(lang: Lang, params: FixtureQuery['params']): PortalUser | undefined {
  if (params.signedIn !== '1') return undefined;
  return {
    name: lang === 'bn' ? S.candidate.nameBn : S.candidate.name,
    registrationNo: S.registrationNumber,
  };
}

function shell({ lang, params }: FixtureQuery, title: string, body: ReactNode): ReactElement {
  const user = userOf(lang, params);
  return (
    <PortalShell
      lang={lang}
      path={homePath(lang)}
      display={displayOf(params)}
      settings={settingsOf(params)}
      lastUpdated={S.lastUpdated}
      user={user}
      currentNav={user === undefined ? 'home' : 'dashboard'}
    >
      <h1>{title}</h1>
      {body}
    </PortalShell>
  );
}

export const shellFixtures: FixtureMap = {
  'utility-bar': {
    render: ({ lang, params }) => {
      const display = displayOf(params);
      return (
        <UtilityBar
          lang={lang}
          path={homePath(lang)}
          theme={display.theme}
          textSize={display.textSize}
        />
      );
    },
  },
  'portal-header': {
    fullPage: true,
    render: ({ lang, params }) => {
      const display = displayOf(params);
      return (
        <div className="rb-root">
          <PortalHeader
            lang={lang}
            user={userOf(lang, params)}
            flow={params.flow === '1'}
            currentNav={params.signedIn === '1' ? 'dashboard' : 'home'}
            utility={
              <UtilityBar
                lang={lang}
                path={homePath(lang)}
                theme={display.theme}
                textSize={display.textSize}
              />
            }
          />
          <main id="main" className="rb-page" tabIndex={-1}>
            <h1>portal-header</h1>
          </main>
        </div>
      );
    },
  },
  'portal-footer': {
    render: ({ lang, params }) => (
      <PortalFooter lang={lang} settings={settingsOf(params)} lastUpdated={S.lastUpdated} />
    ),
  },
  'menu-button': {
    render: ({ lang }) => <MenuButtonHost lang={lang} />,
  },
  'portal-shell': {
    fullPage: true,
    render: (query) => shell(query, 'portal-shell', null),
  },
  links: {
    // The links of TC-R1-38-77: 3 links in the button styles and a plain link in main.
    fullPage: true,
    render: (query) =>
      shell(
        query,
        'links',
        <>
          <div className="rb-actions">
            <Button variant="primary" href="/apply">
              Apply now
            </Button>
            <Button variant="secondary" href="/applications">
              View application
            </Button>
            <Button variant="tertiary" href="/advertisements">
              Read advertisement (PDF, 240 KB)
            </Button>
          </div>
          <p>
            <a href="/help">How to apply</a>
          </p>
        </>,
      ),
  },
};
