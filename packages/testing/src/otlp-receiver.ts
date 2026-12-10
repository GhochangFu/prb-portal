// A fake OTLP receiver for the telemetry tests (R1-40). It listens on 127.0.0.1 on a free port,
// accepts POST /v1/traces and POST /v1/metrics with a JSON body (1 MB at most), keeps each body,
// and answers 200 {}. Each other request gets 404.
import { createServer, type IncomingMessage } from 'node:http';

const MAX_BODY = 1024 * 1024;
const PATHS = new Set(['/v1/traces', '/v1/metrics']);

export interface OtlpRequest {
  path: string;
  body: unknown;
}

export interface OtlpReceiver {
  url: string; // http://127.0.0.1:<port>, with no / at the end
  requests: OtlpRequest[];
  stop: () => Promise<void>;
}

// The body, or undefined when it is larger than MAX_BODY.
async function readBody(req: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function startOtlpReceiver(): Promise<OtlpReceiver> {
  const requests: OtlpRequest[] = [];
  const server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0] ?? '';
    const answer = (status: number, body: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST' || !PATHS.has(path)) {
      req.resume();
      answer(404, { error: 'not_found' });
      return;
    }
    void readBody(req).then((text) => {
      if (text === undefined) {
        answer(413, { error: 'too_large' });
        req.destroy();
        return;
      }
      try {
        requests.push({ path, body: JSON.parse(text) as unknown });
      } catch {
        answer(400, { error: 'bad_json' });
        return;
      }
      answer(200, {});
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
