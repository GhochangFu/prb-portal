// The 2 stream helpers of a file download of the API (R1-28, moved here for R1-55): the check
// that the client is gone, and the wait for the drain of the response.
import type { Response } from 'express';

// True when the response can take no more bytes: the client has gone (close), or the response
// is destroyed or ended. The close can come before the first write (a client that goes away
// during the count), so the listener is set at the start of the export and the flags of res are
// read too.
export type ClosedCheck = () => boolean;

export function closedCheck(res: Response): ClosedCheck {
  // The flag changes in the close listener.
  const state = { closed: false };
  res.once('close', () => {
    state.closed = true;
  });
  return () => state.closed || res.destroyed || res.writableEnded;
}

// Resolves when the response can take more bytes (drain) or is closed.
export function writable(res: Response, isClosed: ClosedCheck): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      res.off('drain', done);
      res.off('close', done);
      resolve();
    };
    res.on('drain', done);
    res.on('close', done);
    if (isClosed()) done();
  });
}
