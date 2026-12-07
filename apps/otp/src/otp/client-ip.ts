// The IP address of the caller for the OTP limits: req.ip, which comes from the connection and
// the setting TRUST_PROXY_HOPS. The body never sets it.
import { isIP } from 'node:net';
import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';

// Throws BadRequestException (400) when req.ip is not an IP address, or has a zone id
// (fe80::1%eth0). With a TRUST_PROXY_HOPS that is too high, req.ip is an X-Forwarded-For entry of
// the client: a bad entry must not give a 500.
export function clientIpOf(req: Request): string {
  const ip = req.ip;
  if (ip === undefined || ip.includes('%') || isIP(ip) === 0) throw new BadRequestException();
  return ip;
}
