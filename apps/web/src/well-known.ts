// The files under /.well-known that let import links open the app instead of
// this site. Both are generated from the deployment config at build time.

import { appleAppSiteAssociation, bundleId, type DeploymentConfig } from '@tupa/core';

/** The apps whose links this domain opens. */
export const APPS = ['trip'] as const;

/**
 * /.well-known/apple-app-site-association: universal links for `<path>` and
 * `<path>/*`, for `<Team ID>.<bundle ID prefix>.trip`. Undefined when no Team
 * ID is configured, in which case the file is left out.
 *
 * There is no `webcredentials` entry: the apps have no accounts or passwords
 * to share with the site.
 */
export function appleAppSiteAssociationFile(config: DeploymentConfig): string | undefined {
  const document = appleAppSiteAssociation(config, APPS);
  return document === undefined ? undefined : `${JSON.stringify(document, null, 2)}\n`;
}

/**
 * /.well-known/assetlinks.json: Android App Links for the same apps.
 *
 * Android checks the SHA-256 fingerprint of the certificate that signs the
 * app. There is no Android build yet, so the list is empty and Android opens
 * links in the browser. When there is one, pass the fingerprints of the
 * upload and Play signing certificates (Play Console → App integrity).
 */
export function assetLinksFile(
  config: DeploymentConfig,
  fingerprints: readonly string[] = [],
): string {
  const document = APPS.map((app) => ({
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: bundleId(config, app),
      sha256_cert_fingerprints: [...fingerprints],
    },
  }));
  return `${JSON.stringify(document, null, 2)}\n`;
}
