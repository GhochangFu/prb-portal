// The IP address of the caller for the OTP limits: req.ip, which comes from the connection and
// the setting TRUST_PROXY_HOPS. The body never sets it.
import { BadRequestException } from '@nestjs/common';
import { isAuditIp } from '@prb/audit';
import type { Request } from 'express';

// Throws BadRequestException (400) when req.ip is not an IP address. With a TRUST_PROXY_HOPS that
// is too high, req.ip is an X-Forwarded-For entry of the client: a bad entry must not give a 500.
export function clientIpOf(req: Request): string {
  const ip = req.ip;
  if (ip === undefined || !isAuditIp(ip)) throw new BadRequestException();
  return ip;
}
