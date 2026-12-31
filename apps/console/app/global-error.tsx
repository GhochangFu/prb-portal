'use client';
// An error of the root layout: this page replaces the layout, so it has its own html and body.
// The text, with no technical detail, no message and no digest of the error (design §16).
import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import '@prb/ui/console.css';
import { PageStrip } from '@prb/ui';
import type { ReactElement } from 'react';
import { TEXT } from '../lib/messages';

export default function GlobalError(): ReactElement {
  return (
    <html lang="en">
      <body className="rb-root rb-console">
        <title>The console is not available now – WBPRB Admin Console</title>
        <main className="rb-console-auth">
          <div className="rb-console-card">
            <PageStrip title="The console is not available now" lead={TEXT.unavailable} />
            <p>
              <a href="/">Go to the home page</a>
            </p>
          </div>
        </main>
      </body>
    </html>
  );
}
