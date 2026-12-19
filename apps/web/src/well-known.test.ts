import { DEFAULT_CONFIG, readConfig } from '@tupa/core';
import { describe, expect, it } from 'vite-plus/test';

import { appleAppSiteAssociationFile, assetLinksFile } from './well-known';

describe('apple-app-site-association', () => {
  it("opens /i in Tupa Trip for Tupa's own deployment", () => {
    const file = appleAppSiteAssociationFile(DEFAULT_CONFIG);
    expect(JSON.parse(file ?? '')).toEqual({
      applinks: {
        details: [
          { appIDs: ['RD548YMR7R.one.tupa.trip'], components: [{ '/': '/i' }, { '/': '/i/*' }] },
        ],
      },
    });
  });

  it('reads the Team ID, bundle ID prefix and link path from the environment', () => {
    const config = readConfig({
      TUPA_APPLE_TEAM_ID: 'ABCDE12345',
      TUPA_BUNDLE_ID_PREFIX: 'org.example',
      TUPA_LINK_PATH: '/open',
    });
    expect(JSON.parse(appleAppSiteAssociationFile(config) ?? '')).toEqual({
      applinks: {
        details: [
          {
            appIDs: ['ABCDE12345.org.example.trip'],
            components: [{ '/': '/open' }, { '/': '/open/*' }],
          },
        ],
      },
    });
  });

  it('is left out when a self-hosted deployment has no Team ID', () => {
    expect(
      appleAppSiteAssociationFile(readConfig({ TUPA_BUNDLE_ID_PREFIX: 'org.example' })),
    ).toBeUndefined();
  });

  it('has no webcredentials, since there are no passwords to share', () => {
    expect(appleAppSiteAssociationFile(DEFAULT_CONFIG)).not.toContain('webcredentials');
  });
});

describe('assetlinks.json', () => {
  it('names the Android package with no fingerprints until there is a build', () => {
    expect(JSON.parse(assetLinksFile(DEFAULT_CONFIG))).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'one.tupa.trip',
          sha256_cert_fingerprints: [],
        },
      },
    ]);
  });

  it('lists fingerprints when given', () => {
    const file = JSON.parse(assetLinksFile(DEFAULT_CONFIG, ['AB:CD'])) as [
      { target: { sha256_cert_fingerprints: string[] } },
    ];
    expect(file[0].target.sha256_cert_fingerprints).toEqual(['AB:CD']);
  });
});
