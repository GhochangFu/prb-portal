'use client';
// The button of /sign-out: 1 DELETE /admin/v1/session (R1-07) from the browser on the same
// origin, so the admin group checks the Origin. A GET of /sign-out only shows this button.
import { Button, Notice } from '@prb/ui';
import { useRef, useState, type ReactElement } from 'react';
import { signOut } from '../../lib/admin-api.client';

const NOT_DONE = 'The sign-out did not work. Try again.';

export function SignOutButton(): ReactElement {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const onClick = (): void => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    void signOut().then((result) => {
      if (result.status === 'ok') {
        window.location.assign('/sign-in?notice=signed-out');
        return;
      }
      running.current = false;
      setBusy(false);
      setFailed(true);
    });
  };

  return (
    <>
      {failed ? (
        <Notice tone="danger" announce>
          {NOT_DONE}
        </Notice>
      ) : null}
      <Button variant="primary" busy={busy} onClick={onClick}>
        Sign out
      </Button>
    </>
  );
}
