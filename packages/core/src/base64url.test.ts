import { describe, expect, it } from 'vite-plus/test';

import { strToU8 } from 'fflate';

import { fromBase64Url, toBase64Url } from './base64url';

// A small deterministic generator, so failures reproduce.
function bytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let x = seed;
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}

describe('base64url', () => {
  it('matches the RFC 4648 test vectors', () => {
    const vectors: [string, string][] = [
      ['', ''],
      ['f', 'Zg'],
      ['fo', 'Zm8'],
      ['foo', 'Zm9v'],
      ['foob', 'Zm9vYg'],
      ['fooba', 'Zm9vYmE'],
      ['foobar', 'Zm9vYmFy'],
    ];
    for (const [plain, encoded] of vectors) {
      const data = strToU8(plain);
      expect(toBase64Url(data)).toBe(encoded);
      expect(fromBase64Url(encoded)).toEqual(data);
    }
  });

  it('uses the URL-safe alphabet', () => {
    expect(toBase64Url(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe('-_-_');
  });

  it('round-trips arbitrary bytes of every length', () => {
    for (let length = 0; length < 300; length++) {
      const data = bytes(length, length + 1);
      const encoded = toBase64Url(data);
      expect(encoded).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(fromBase64Url(encoded)).toEqual(data);
    }
  });

  it('accepts padding', () => {
    expect(fromBase64Url('Zm8=')).toEqual(strToU8('fo'));
  });

  it.each(['Zm9v+', 'Zm9v/', 'Zm 9v', 'Zm9vY', 'Zm9v€'])('rejects %j', (text) => {
    expect(fromBase64Url(text)).toBeUndefined();
  });
});
