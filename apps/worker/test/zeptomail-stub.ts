// A test support file (not a test): a fake ZeptoMail API. It is the worker copy of
// packages/notify/test/support/zeptomail-stub.ts. It listens on 127.0.0.1 on a free port, reads the
// full body of each request, keeps the request, and then gives the answer of the test.
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

export interface StubRequest {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: string; // UTF-8
}

// index: 0 for the first request.
export type StubAnswer = (
  request: StubRequest,
  response: ServerResponse,
  index: number,
) => void | Promise<void>;

export interface ZeptomailStub {
  readonly url: string; // http://127.0.0.1:<port>
  readonly requests: StubRequest[];
  // The count of the sockets that are closed.
  closedSockets(): number;
  // The answer of each later request.
  answer(next: StubAnswer): void;
  // Destroys each open socket, then closes the server.
  close(): Promise<void>;
}

export const GOOD_REQUEST_ID = 'req-1.A_b';

export function answerWith(
  status: number,
  body = '',
  headers: Record<string, string> = {},
): StubAnswer {
  return (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json', ...headers });
    response.end(body);
  };
}

// The answer of an accepted message. With `undefined` given as the value, the body has no
// `request_id`.
export function good(...requestId: [unknown?]): StubAnswer {
  const body = {
    data: [{ code: 'EM_104', additional_info: [], message: 'OK' }],
    message: 'OK',
    request_id: requestId.length === 0 ? GOOD_REQUEST_ID : requestId[0],
  };
  return answerWith(201, JSON.stringify(body));
}

export function bodyOf(request: StubRequest): Record<string, unknown> {
  return JSON.parse(request.body) as Record<string, unknown>;
}

// The body of an API error that repeats the key, the address and the text of the request.
export function apiError(request: StubRequest): string {
  const { to, textbody } = bodyOf(request);
  const [first] = to as { email_address: { address: string } }[];
  const parts = [request.headers.authorization, first?.email_address.address, textbody];
  return JSON.stringify({
    data: { error_code: 'TM_3004', message: `Invalid request ${parts.join(' ')}` },
    message: 'error',
  });
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request as AsyncIterable<Buffer>) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

export async function startZeptomailStub(answer: StubAnswer = good()): Promise<ZeptomailStub> {
  const requests: StubRequest[] = [];
  const open = new Set<Socket>();
  let closed = 0;
  let current = answer;

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const kept: StubRequest = {
      method: request.method ?? '',
      path: request.url ?? '',
      headers: request.headers,
      body: await readBody(request),
    };
    requests.push(kept);
    await current(kept, response, requests.length - 1);
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => {
      response.destroy();
    });
  });
  server.on('connection', (socket) => {
    open.add(socket);
    socket.once('close', () => {
      open.delete(socket);
      closed += 1;
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${String(port)}`,
    requests,
    closedSockets: () => closed,
    answer(next) {
      current = next;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        for (const socket of open) socket.destroy();
      }),
  };
}
