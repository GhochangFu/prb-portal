// Cache-Control: no-store on each answer of the API (both groups) and of the OTP service (design §7:
// shared computers; §16.1: the CDN). The middleware sets the header before the guard and the route,
// so an answer of the guard (401, 403), of the error filter and of a path with no route (404) has it
// too.
import type { NextFunction, Request, Response } from 'express';

export function noStore(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  next();
}
