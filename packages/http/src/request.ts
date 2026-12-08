// The values of a request that the API and the OTP service read: the client IP address and the
// request ID. The body and the headers of the caller never set them.
import { isIP } from 'node:net';
import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';

// The client IP address: req.ip, which comes from the connection and the setting
// TRUST_PROXY_HOPS. Throws BadRequestException (400) when req.ip is not an IP address, or has a
// zone id (fe80::1%eth0). With a TRUST_PROXY_HOPS that is too high, req.ip is an X-Forwarded-For
// entry of the client: a bad entry must not give a 500.
export function clientIpOf(req: Request): string {
  const ip = req.ip;
  if (ip === undefined || ip.includes('%') || isIP(ip) === 0) throw new BadRequestException();
  return ip;
}

// The request ID that the HTTP logger gives (a new UUID v4), or null.
export function requestIdOf(req: Request): string | null {
  const id: unknown = (req as Request & { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}
