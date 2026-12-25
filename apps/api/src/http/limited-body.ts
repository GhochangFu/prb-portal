// The bytes of a request body up to a limit, for a middleware that runs before the JSON parser of
// Nest. A body of more than `maxBytes` bytes gives 413 payload_too_large (SafeErrorFilter); the rest
// of it is not read. The parser of Nest then finds the request read and skips it.
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { Request } from 'express';

export function readLimitedBody(
  req: Request,
  maxBytes: number,
  done: (result: { ok: true; body: Buffer } | { ok: false; error: Error }) => void,
): void {
  const declared = Number(req.headers['content-length'] ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    done({ ok: false, error: new PayloadTooLargeException() });
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  let settled = false;
  const finish = (error?: Error): void => {
    if (settled) return;
    settled = true;
    req.removeListener('data', onData);
    req.removeListener('end', onEnd);
    req.removeListener('error', onError);
    if (error !== undefined) {
      req.pause();
      done({ ok: false, error });
      return;
    }
    done({ ok: true, body: Buffer.concat(chunks, size) });
  };
  const onData = (chunk: Buffer): void => {
    size += chunk.length;
    if (size > maxBytes) finish(new PayloadTooLargeException());
    else chunks.push(chunk);
  };
  const onEnd = (): void => {
    finish();
  };
  const onError = (): void => {
    finish(new BadRequestException());
  };
  req.on('data', onData);
  req.on('end', onEnd);
  req.on('error', onError);
}
