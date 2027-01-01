/*
 * The relay keeps nothing, so everything it has to know again travels with whoever comes back: the
 * browser holds it in a cookie, ChatGPT in its tokens. Only this key opens them, and a change of one
 * bit makes them worthless.
 */

/** What a sealed text is for. One made for a purpose never opens for another. */
type Purpose = 'visit' | 'code' | 'access' | 'refresh';

const encoder = new TextEncoder();
export const base64url = (data: Uint8Array) => {
  let text = '';
  for (const byte of data) text += String.fromCharCode(byte);
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};
const fromBase64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

export const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (text: string) =>
  base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));

/** Seals with a secret of at least 32 bytes in hex. */
export function sealer(secret: string) {
  if (!/^[0-9a-f]{64,}$/.test(secret)) throw Error('RELAY_KEY must be 64 or more hex digits.');
  const master = crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, [
    'deriveKey',
  ]);
  const keys = new Map<Purpose, Promise<CryptoKey>>();
  const keyFor = (purpose: Purpose) => {
    const known = keys.get(purpose);
    if (known) return known;
    const key = master.then((from) =>
      crypto.subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: encoder.encode('tupa relay 1'),
          info: encoder.encode(purpose),
        },
        from,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      ),
    );
    keys.set(purpose, key);
    return key;
  };
  return {
    async seal(purpose: Purpose, value: object, expires: number) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        await keyFor(purpose),
        encoder.encode(JSON.stringify({ ...value, expires })),
      );
      return `r1_${base64url(iv)}${base64url(new Uint8Array(sealed))}`;
    },
    /** What was sealed, or nothing when it is over, was changed or was never ours. */
    async open<T>(purpose: Purpose, text: string | undefined): Promise<T | undefined> {
      // Twelve bytes are always sixteen letters.
      const [, iv, sealed] = /^r1_([\w-]{16})([\w-]{24,8000})$/.exec(text ?? '') ?? [];
      if (!iv || !sealed) return;
      try {
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: fromBase64url(iv) },
          await keyFor(purpose),
          fromBase64url(sealed),
        );
        const value = JSON.parse(new TextDecoder().decode(plain)) as T & { expires: number };
        return value.expires > Date.now() ? value : undefined;
      } catch {
        return;
      }
    },
  };
}
export type Sealer = ReturnType<typeof sealer>;
