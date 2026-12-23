// The HTTP transport of the send adapters (R1-110), on the built-in fetch. Internal: index.ts does
// not export it. 1 POST with a JSON body, 1 try, no redirect: the message and a key go only to the
// address of the settings. It never throws and never logs. Each adapter makes its own errors from
// the result.

// The time limit of the full call: the connection, the headers and the body.
export const HTTP_TIMEOUT_MS = 10_000;
// The transport reads at most this count of bytes of an answer.
export const HTTP_ANSWER_MAX_BYTES = 65_536;

export type HttpPostResult =
  // A connection error or a timeout, before the answer or in its body.
  | { kind: 'no_answer' }
  // Not 200 to 299. The body is cancelled and not read.
  | { kind: 'status'; status: number }
  // 2xx, and more than HTTP_ANSWER_MAX_BYTES. The connection is closed.
  | { kind: 'too_large' }
  // 2xx. The UTF-8 text of the body ('' with no body).
  | { kind: 'answer'; text: string };

// The text of a 2xx answer. An answer that is too large closes the connection.
async function readAnswer(
  response: Response,
  controller: AbortController,
): Promise<HttpPostResult> {
  if (response.body === null) return { kind: 'answer', text: '' };
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let chunk: Uint8Array | undefined;
    try {
      chunk = (await reader.read()).value;
    } catch {
      return { kind: 'no_answer' };
    }
    if (chunk === undefined) {
      return { kind: 'answer', text: Buffer.concat(chunks).toString('utf8') };
    }
    size += chunk.length;
    if (size > HTTP_ANSWER_MAX_BYTES) {
      controller.abort();
      return { kind: 'too_large' };
    }
    chunks.push(chunk);
  }
}

// `headers` adds to content-type and accept, which are application/json.
export async function postJson(options: {
  url: string;
  body: string;
  timeoutMs: number;
  headers?: Record<string, string>;
}): Promise<HttpPostResult> {
  const controller = new AbortController();
  let response: Response;
  try {
    response = await fetch(options.url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.any([AbortSignal.timeout(options.timeoutMs), controller.signal]),
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...options.headers,
      },
      body: options.body,
    });
  } catch {
    return { kind: 'no_answer' };
  }
  if (response.status < 200 || response.status > 299) {
    await response.body?.cancel().catch(() => undefined);
    return { kind: 'status', status: response.status };
  }
  return readAnswer(response, controller);
}
