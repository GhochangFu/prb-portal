'use client';
// An error of the root layout: this page replaces the layout, so it has its own html and body.
// The text, with no technical detail, no message and no digest of the error (design §16).
import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import { PageHeader } from '@prb/ui';
import type { ReactElement } from 'react';
import { TEXT } from '../lib/messages';

export default function GlobalError(): ReactElement {
  return (
    <html lang="en">
      <body>
        <title>The console is not available now – WBPRB Admin Console</title>
        <main>
          <PageHeader title="The console is not available now" lead={TEXT.unavailable} />
          <p>
            <a href="/">Go to the home page</a>
          </p>
        </main>
      </body>
    </html>
  );
}
