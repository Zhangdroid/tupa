import { describe, expect, it } from 'vite-plus/test';

import { SUPPORT_EMAIL, pageValues, placeholders, readSiteConfig } from './site';

describe('readSiteConfig', () => {
  it("defaults to Tupa's own site", () => {
    const site = readSiteConfig({});
    expect(site.supportEmail).toBe(SUPPORT_EMAIL);
    expect(site.scheme).toBe('tupa');
    expect(site.appStoreUrl).toBeUndefined();
    expect(pageValues(site)).toMatchObject({
      mcpUrl: 'https://mcp.tupa.one/mcp',
      linkBase: 'https://tupa.one/i',
      tripAppName: 'Tupa Trip',
      supportEmail: 'support@tupa.one',
      appStoreUrl: '',
    });
  });

  it('reads a self-hosted deployment', () => {
    const site = readSiteConfig({
      TUPA_APP_NAME: 'Voyage',
      TUPA_MCP_ORIGIN: 'https://mcp.example.org',
      TUPA_SUPPORT_EMAIL: 'help@example.org',
      TUPA_SCHEME: 'voyage',
      TUPA_APP_STORE_URL: 'https://apps.apple.com/app/id1',
    });
    expect(pageValues(site)).toMatchObject({
      appName: 'Voyage',
      tripAppName: 'Voyage Trip',
      mcpUrl: 'https://mcp.example.org/mcp',
      supportEmail: 'help@example.org',
      scheme: 'voyage',
      appStoreUrl: 'https://apps.apple.com/app/id1',
    });
  });

  it.each([
    ['TUPA_SCHEME', 'not a scheme'],
    ['TUPA_APP_STORE_URL', 'http://example.org'],
    ['TUPA_SUPPORT_EMAIL', 'nobody'],
  ])('names the variable when %s is malformed', (name, value) => {
    expect(() => readSiteConfig({ [name]: value })).toThrow(name);
  });
});

describe('placeholders', () => {
  it('lists the settings still to fill in', () => {
    expect(placeholders({ a: 'TODO: x', b: 'done' })).toEqual(['a']);
    expect(placeholders(pageValues(readSiteConfig({})))).toEqual([]);
  });
});
