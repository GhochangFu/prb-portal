// The PUT of the file to the storage. It uses XMLHttpRequest, because fetch has no upload
// progress. It does not set Content-Length: the browser sets it. No link or header is logged.
import type { UploadLink } from '../../../lib/candidate-api.client';

/** The longest time of 1 PUT: 2 minutes (a slow line, a file of 300 KB). */
export const PUT_TIMEOUT_MS = 120000;

export function putFile(
  link: UploadLink,
  blob: Blob,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<'ok' | 'failed'> {
  if (signal.aborted) return Promise.resolve('failed');
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const onAbort = () => {
      xhr.abort();
    };
    const done = (result: 'ok' | 'failed') => {
      signal.removeEventListener('abort', onAbort);
      resolve(result);
    };
    xhr.open('PUT', link.url);
    xhr.timeout = PUT_TIMEOUT_MS;
    for (const [name, value] of Object.entries(link.headers)) {
      // Content-Length is a forbidden header: the browser sends the length of the body itself.
      if (name.toLowerCase() !== 'content-length') xhr.setRequestHeader(name, value);
    }
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener('load', () => {
      const ok = xhr.status >= 200 && xhr.status < 300;
      if (ok) onProgress(100);
      done(ok ? 'ok' : 'failed');
    });
    xhr.addEventListener('error', () => {
      done('failed');
    });
    xhr.addEventListener('timeout', () => {
      done('failed');
    });
    xhr.addEventListener('abort', () => {
      done('failed');
    });
    signal.addEventListener('abort', onAbort, { once: true });
    xhr.send(blob);
  });
}
