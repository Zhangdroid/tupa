import { describe, expect, it } from 'vite-plus/test';

import {
  DEFAULT_CONFIG,
  appleAppSiteAssociation,
  associatedDomain,
  bundleId,
  linkBase,
  linkHost,
  readConfig,
} from './config';
import { LINK_BASE } from './link';

describe('readConfig', () => {
  it('uses the defaults when nothing is set', () => {
    expect(readConfig({})).toEqual(DEFAULT_CONFIG);
    expect(readConfig({ TUPA_APP_NAME: '  ', TUPA_LINK_ORIGIN: '' })).toEqual(DEFAULT_CONFIG);
    expect(LINK_BASE).toBe('https://tupa.one/i');
  });

  it('reads every setting from the environment', () => {
    const config = readConfig({
      TUPA_APP_NAME: 'Voyage',
      TUPA_LINK_ORIGIN: 'https://Trips.Example.org/',
      TUPA_LINK_PATH: '/open',
      TUPA_MCP_ORIGIN: 'https://mcp.example.org',
      TUPA_BUNDLE_ID_PREFIX: 'org.example',
      TUPA_APPLE_TEAM_ID: 'ABCDE12345',
    });
    expect(config).toEqual({
      appName: 'Voyage',
      linkOrigin: 'https://trips.example.org',
      linkPath: '/open',
      mcpOrigin: 'https://mcp.example.org',
      bundleIdPrefix: 'org.example',
      iCloudContainer: 'iCloud.org.example',
      appleTeamId: 'ABCDE12345',
      photosOrigin: 'https://trips.example.org/api/photos',
      flightsOrigin: 'https://trips.example.org/api/flights',
      weatherOrigin: 'https://trips.example.org/api/weather',
    });
    expect(linkBase(config)).toBe('https://trips.example.org/open');
    expect(linkHost(config)).toBe('trips.example.org');
    expect(bundleId(config, 'trip')).toBe('org.example.trip');
    expect(associatedDomain(config)).toBe('applinks:trips.example.org');
  });

  it('finds the photo proxy on the link domain, elsewhere, or nowhere', () => {
    expect(readConfig({}).photosOrigin).toBe('https://tupa.one/api/photos');
    expect(readConfig({ TUPA_PHOTOS_ORIGIN: 'https://Photos.Example.org/v1/' }).photosOrigin).toBe(
      'https://photos.example.org/v1',
    );
    expect(readConfig({ TUPA_PHOTOS_ORIGIN: ' ' }).photosOrigin).toBe('');
    expect(() => readConfig({ TUPA_PHOTOS_ORIGIN: 'http://example.org/api' })).toThrow(
      'TUPA_PHOTOS_ORIGIN must use https.',
    );
  });

  it('finds the flight lookup the same way', () => {
    expect(readConfig({}).flightsOrigin).toBe('https://tupa.one/api/flights');
    expect(
      readConfig({ TUPA_FLIGHTS_ORIGIN: 'http://localhost:8787/api/flights' }).flightsOrigin,
    ).toBe('http://localhost:8787/api/flights');
    expect(readConfig({ TUPA_FLIGHTS_ORIGIN: '' }).flightsOrigin).toBe('');
  });

  it('finds the weather the same way', () => {
    expect(readConfig({}).weatherOrigin).toBe('https://tupa.one/api/weather');
    expect(readConfig({ TUPA_WEATHER_ORIGIN: '' }).weatherOrigin).toBe('');
  });

  it('allows plain HTTP only for local development', () => {
    expect(readConfig({ TUPA_LINK_ORIGIN: 'http://localhost:8081' }).linkOrigin).toBe(
      'http://localhost:8081',
    );
    expect(() => readConfig({ TUPA_LINK_ORIGIN: 'http://example.org' })).toThrow(
      'TUPA_LINK_ORIGIN must use https.',
    );
  });

  it.each([
    ['TUPA_LINK_ORIGIN', 'https://example.org/i'],
    ['TUPA_MCP_ORIGIN', 'example.org'],
    ['TUPA_LINK_PATH', 'i'],
    ['TUPA_BUNDLE_ID_PREFIX', 'example'],
    ['TUPA_ICLOUD_CONTAINER', 'org.example'],
    ['TUPA_APPLE_TEAM_ID', 'abc'],
    ['TUPA_APP_NAME', 'A name far too long for the status lines ChatGPT shows'],
  ])('names the variable when %s is malformed', (variable, value) => {
    expect(() => readConfig({ [variable]: value })).toThrow(variable);
  });
});

describe('appleAppSiteAssociation', () => {
  it("uses Tupa's Team ID only for Tupa's own bundle IDs", () => {
    expect(DEFAULT_CONFIG.appleTeamId).toBe('RD548YMR7R');
    expect(appleAppSiteAssociation(readConfig({}))).toEqual({
      applinks: {
        details: [
          { appIDs: ['RD548YMR7R.one.tupa.trip'], components: [{ '/': '/i' }, { '/': '/i/*' }] },
        ],
      },
    });
    const selfHosted = readConfig({ TUPA_BUNDLE_ID_PREFIX: 'org.example' });
    expect(selfHosted.appleTeamId).toBeUndefined();
    expect(appleAppSiteAssociation(selfHosted)).toBeUndefined();
  });

  it('opens import links in each app', () => {
    const config = readConfig({ TUPA_APPLE_TEAM_ID: 'ABCDE12345' });
    expect(appleAppSiteAssociation(config, ['trip', 'notes'])).toEqual({
      applinks: {
        details: [
          {
            appIDs: ['ABCDE12345.one.tupa.trip', 'ABCDE12345.one.tupa.notes'],
            components: [{ '/': '/i' }, { '/': '/i/*' }],
          },
        ],
      },
    });
  });
});
