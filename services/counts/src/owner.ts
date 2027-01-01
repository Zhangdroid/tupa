/**
 * The SHA-256 of the key in the owner's private link, which is 32 random bytes. Nobody can work the key
 * out of it, so it may stand here. For another link: `openssl rand -hex 32`, and put its hash here.
 */
const KEY = '7cd7e5f1deccda46f10008c5aea0008a34abd982126025d0a07f4b0a1489f178';
const COOKIE = '__Host-owner';

export const isKey = async (key: string) => {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return (
    [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('') === KEY
  );
};
/** Whether the request comes from a browser that opened the private link once. */
export const isOwner = async (request: Request) => {
  const found = new RegExp(`(?:^|; )${COOKIE}=([0-9a-f]{64})(?:;|$)`).exec(
    request.headers.get('Cookie') ?? '',
  )?.[1];
  return found !== undefined && isKey(found);
};
/** A year and a month, the longest that browsers keep one. */
export const cookieFor = (key: string) =>
  `${COOKIE}=${key}; Path=/; Max-Age=34560000; Secure; HttpOnly; SameSite=Lax`;
