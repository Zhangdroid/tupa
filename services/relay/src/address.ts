/** Why an address can't be the one of a server that an assistant reaches. */
export type AddressProblem = 'empty' | 'insecure' | 'private' | 'invalid';

/** Names that only exist inside a network. */
const INSIDE =
  /\.(local|localhost|internal|intranet|lan|home|corp|private|test|invalid|example|onion|home\.arpa)$/;

/**
 * The origin of what someone typed, such as `tupa.example.com` or a link copied from the browser.
 * With `isLocal` it may also be a server on this computer, to try the relay.
 */
export function readAddress(
  typed: string,
  isLocal = false,
): { origin: string } | { problem: AddressProblem } {
  const text = typed.trim();
  if (!text) return { problem: 'empty' };
  if (text.length > 2000) return { problem: 'invalid' };
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password)
    return { problem: 'invalid' };
  const { hostname, origin, port, protocol } = url;
  if (isLocal && hostname === 'localhost') return { origin };
  // The parser writes each kind of number as an address of four parts, so none has a name at the end.
  const isNumber = /^\[|\.\d+$/.test(hostname);
  if (isNumber || !hostname.includes('.') || INSIDE.test(hostname)) return { problem: 'private' };
  if (
    !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(hostname) ||
    hostname.length > 253
  )
    return { problem: 'invalid' };
  if (protocol !== 'https:') return { problem: 'insecure' };
  // Nobody shall look through the ports of a stranger with it.
  if (port && port !== '8443') return { problem: 'invalid' };
  return { origin };
}
