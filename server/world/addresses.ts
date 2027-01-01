/**
 * Tells the public web from everything else. A server at home stands beside a router, a printer and
 * other people's computers, and one at a host beside the service that hands out its keys. An
 * address that someone was sent must not reach any of them.
 */

function ofV4(address: string) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !(part >= 0 && part <= 255))) return undefined;
  return parts as [number, number, number, number];
}
function isPublicV4([a, b, c]: [number, number, number, number]) {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b < 128) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b < 32) return false;
  if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
    return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  // 198.18.0.0/15 is open: nobody uses it as a network, and proxies such as Clash answer every
  // name with an address from it.
  return true;
}
/** The eight parts of an IPv6 address, with or without `::` and with an IPv4 address at its end. */
function ofV6(address: string) {
  let text = address.toLowerCase().split('%')[0]!;
  const last = /(?:^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(text)?.[1];
  if (last) {
    const four = ofV4(last);
    if (!four) return undefined;
    const [a, b, c, d] = four;
    text = `${text.slice(0, -last.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return undefined;
  const [start, end] = halves.map((half) => (half ? half.split(':') : [])) as [
    string[],
    string[] | undefined,
  ];
  const missing = 8 - start.length - (end?.length ?? 0);
  if (end ? missing < 1 : missing !== 0) return undefined;
  const parts = [...start, ...Array<string>(end ? missing : 0).fill('0'), ...(end ?? [])];
  if (!parts.every((part) => /^[0-9a-f]{1,4}$/.test(part))) return undefined;
  return parts.map((part) => parseInt(part, 16));
}
function isPublicV6(parts: number[]) {
  const [a, b] = parts as [number, number];
  // An IPv4 address in the clothes of the other kind.
  if (parts.slice(0, 5).every((part) => part === 0) && parts[5] === 0xffff)
    return isPublicV4([parts[6]! >> 8, parts[6]! & 255, parts[7]! >> 8, parts[7]! & 255]);
  // Only 2000::/3 is given out. Tunnels in it lead to IPv4 addresses, and one part is for books.
  if (a < 0x2000 || a > 0x3fff) return false;
  if (a === 0x2002 || (a === 0x2001 && (b < 0x0200 || b === 0x0db8))) return false;
  return !(a === 0x3fff && b < 0x1000);
}
/** Whether this IP address belongs to the public web. */
export function isPublicIp(address: string) {
  if (address.includes(':')) {
    const parts = ofV6(address);
    return parts !== undefined && isPublicV6(parts);
  }
  const parts = ofV4(address);
  return parts !== undefined && isPublicV4(parts);
}

const localNames = /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|private|arpa|test)$/;
/**
 * Whether an address may be asked, as far as its text tells. A name can still lead to a private
 * network, so a host that stands in one also has to look where the name leads, see `outside.ts`.
 */
export function isPublicAddress(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username || url.password || url.port) return false;
  const name = url.hostname.replace(/\.$/, '');
  if (name.startsWith('[')) return isPublicIp(name.slice(1, -1));
  // The parser has turned 127.1, 0x7f000001 and 2130706433 into 127.0.0.1 by now.
  if (/^[\d.]+$/.test(name)) return isPublicIp(name);
  return name.includes('.') && !localNames.test(name);
}
