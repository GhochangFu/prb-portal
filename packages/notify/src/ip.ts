// The key of the IP limits (design 5.2). An IPv4 address is its own key. An IPv4-mapped IPv6
// address gives its IPv4 address. Another IPv6 address gives its /64 prefix: 1 person can have
// many addresses of 1 prefix. An address with a zone (%) is refused.
import { isIP } from 'node:net';
import { NotifyError } from './errors.js';

function hexGroups(part: string): number[] {
  return part === '' ? [] : part.split(':').map((group) => Number.parseInt(group, 16));
}

// The 8 groups of an IPv6 address, as numbers. The caller checked the address with isIP.
function ipv6Groups(ip: string): number[] {
  let head = ip;
  let tail: number[] = [];
  const lastColon = ip.lastIndexOf(':');
  const last = ip.slice(lastColon + 1);
  if (last.includes('.')) {
    // The last 2 groups are in IPv4 form.
    const [a = 0, b = 0, c = 0, d = 0] = last.split('.').map(Number);
    tail = [a * 256 + b, c * 256 + d];
    head = ip.slice(0, lastColon + 1);
    if (!head.endsWith('::')) head = head.slice(0, -1);
  }
  const gap = head.indexOf('::');
  if (gap < 0) return [...hexGroups(head), ...tail];
  const left = hexGroups(head.slice(0, gap));
  const right = hexGroups(head.slice(gap + 2));
  const zeros = new Array<number>(8 - tail.length - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right, ...tail];
}

// The limit key of an IP address. Throws NotifyError('invalid_ip').
export function ipLimitKey(ip: string): string {
  if (ip.includes('%')) throw new NotifyError('invalid_ip');
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6) throw new NotifyError('invalid_ip');
  const groups = ipv6Groups(ip);
  const [g6 = 0, g7 = 0] = groups.slice(6);
  const mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (mapped) return [g6 >> 8, g6 & 255, g7 >> 8, g7 & 255].join('.');
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}::/64`;
}
