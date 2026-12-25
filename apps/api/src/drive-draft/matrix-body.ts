// The JSON body of the save of a seat matrix (R1-108, design §16): this route reads at most 512 KiB,
// because a matrix with 50 posts and 20 kinds is longer than the 100 KB of the other routes. The
// middleware has its own name: with a layer `jsonParser`, Nest adds no JSON parser for the other
// routes. It runs before StaffGuard, so also a caller with no session gets 413, 415 and 400.
import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { readLimitedBody } from '../http/limited-body.js';

export const MATRIX_BODY_MAX_BYTES = 512 * 1024;
// The router ignores the letter case and a last slash too.
const MATRIX_PATH = /^\/admin\/v1\/drive-drafts\/[^/]+\/seat-matrix\/?$/i;

function hasBody({ headers }: Request): boolean {
  return headers['transfer-encoding'] !== undefined || Number(headers['content-length'] ?? 0) !== 0;
}

function hasPlainJson(req: Request): boolean {
  const type = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  const encoding = req.headers['content-encoding']?.trim().toLowerCase();
  return type === 'application/json' && (encoding ?? 'identity') === 'identity';
}

// The object of a JSON text in UTF-8, or undefined.
function objectOf(bytes: Buffer): object | undefined {
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function seatMatrixBody(req: Request, _res: Response, next: NextFunction): void {
  // With no body, the guard and the check of the body give the answer.
  if (req.method !== 'POST' || !MATRIX_PATH.test(req.path) || !hasBody(req)) {
    next();
    return;
  }
  if (!hasPlainJson(req)) {
    next(new UnsupportedMediaTypeException());
    return;
  }
  readLimitedBody(req, MATRIX_BODY_MAX_BYTES, (result) => {
    if (!result.ok) {
      next(result.error);
      return;
    }
    const body = objectOf(result.body);
    if (body === undefined) {
      next(new BadRequestException());
      return;
    }
    req.body = body;
    next();
  });
}
