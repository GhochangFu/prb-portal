// The banner of the home page: the headline and the actions, then the board with the panel of 1
// open drive (the children) or with 1 line of text.
import { Button, type Lang, languageHref, type MessageKey, PORTAL_ROUTES, t } from '@prb/ui';
import type { ReactElement } from 'react';

export function Hero({
  lang,
  signedIn,
  empty,
  children,
}: {
  lang: Lang;
  signedIn: boolean;
  /** The text of the board when there is no panel. */
  empty: MessageKey;
  children: ReactElement | null;
}): ReactElement {
  return (
    <div className="rb-home-hero">
      <div className="rb-home-in">
        <div>
          <h1>{t(lang, 'home.hero.title')}</h1>
          <p className="rb-home-lead">{t(lang, 'home.hero.lead')}</p>
          <div className="rb-home-hero-actions">
            {signedIn ? (
              <Button variant="primary" href={languageHref(PORTAL_ROUTES.dashboard, lang)}>
                {t(lang, 'home.hero.dashboard')}
              </Button>
            ) : (
              <>
                <Button variant="primary" href={languageHref(PORTAL_ROUTES.signUp, lang)}>
                  {t(lang, 'shell.signUp')}
                </Button>
                <Button variant="secondary" href={languageHref(PORTAL_ROUTES.logIn, lang)}>
                  {t(lang, 'shell.logIn')}
                </Button>
              </>
            )}
          </div>
        </div>
        <div className="rb-home-board">
          {children ?? <p className="rb-home-tile">{t(lang, empty)}</p>}
        </div>
      </div>
    </div>
  );
}
