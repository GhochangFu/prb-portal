// The PUT of the file to the storage. It uses XMLHttpRequest, because fetch has no upload
// progress. It does not set Content-Length: the browser sets it. No link or header is logged.
import type { UploadLink } from '../../../lib/candidate-api.client';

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
    for (const [name, value] of Object.entries(link.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener('load', () => {
      done(xhr.status >= 200 && xhr.status < 300 ? 'ok' : 'failed');
    });
    xhr.addEventListener('error', () => {
      done('failed');
    });
    xhr.addEventListener('abort', () => {
      done('failed');
    });
    signal.addEventListener('abort', onAbort, { once: true });
    xhr.send(blob);
  });
}
