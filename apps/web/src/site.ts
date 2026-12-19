// What the website says about the deployment it belongs to. The TUPA_*
// values come from `readConfig` (see docs/self-hosting.md); the rest are the
// site's own settings, each in one place.

import { bundleId, linkBase, readConfig, type DeploymentConfig } from '@tupa/core';

/**
 * Where people write for help. Mail to this address is not routed anywhere
 * yet: set up Cloudflare Email Routing for tupa.one before publishing.
 */
export const SUPPORT_EMAIL = 'support@tupa.one';

/**
 * The App Store page of Tupa Trip, or undefined while the app is not out.
 * While it is undefined, pages say the app is coming soon.
 */
export const APP_STORE_URL: string | undefined = undefined;

/**
 * Who runs Tupa, as the privacy policy and terms name them. The directories
 * that list the connector ask for the same name as the verified publisher.
 */
export const OPERATOR = 'Zhuo Zhang';

/**
 * The law that governs the terms of use, such as "the laws of England and
 * Wales". A placeholder: fill it in before publishing.
 */
export const GOVERNING_LAW = 'the laws of the country where you live';

/** The date the privacy policy and terms take effect. */
export const POLICY_DATE = '2026-12-18';

/** The app's URL scheme, for `tupa://i#…`. Matches `scheme` in apps/trip/app.config.ts. */
export const DEFAULT_SCHEME = 'tupa';

export interface SiteConfig extends DeploymentConfig {
  /** Where people write for help. `TUPA_SUPPORT_EMAIL` overrides it. */
  supportEmail: string;
  /** The Trip app's URL scheme. `TUPA_SCHEME` overrides it, as in the app's build. */
  scheme: string;
  /** The App Store page, once there is one. `TUPA_APP_STORE_URL` overrides it. */
  appStoreUrl: string | undefined;
}

/** Reads the site's settings from the environment, falling back to Tupa's own. */
export function readSiteConfig(env: Readonly<Record<string, unknown>> = {}): SiteConfig {
  const get = (name: string): string | undefined => {
    const value = env[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };
  const scheme = get('TUPA_SCHEME') ?? DEFAULT_SCHEME;
  if (!/^[a-z][a-z0-9+.-]*$/.test(scheme)) {
    throw new Error('TUPA_SCHEME must be a URL scheme such as tupa.');
  }
  const appStoreUrl = get('TUPA_APP_STORE_URL') ?? APP_STORE_URL;
  if (appStoreUrl !== undefined && !appStoreUrl.startsWith('https://')) {
    throw new Error('TUPA_APP_STORE_URL must be an https URL.');
  }
  const supportEmail = get('TUPA_SUPPORT_EMAIL') ?? SUPPORT_EMAIL;
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(supportEmail)) {
    throw new Error('TUPA_SUPPORT_EMAIL must be an email address.');
  }
  return { ...readConfig(env), supportEmail, scheme, appStoreUrl };
}

/**
 * The values pages use, as `{site.name}` in Astro, which escapes them. Each is
 * plain text.
 */
export function pageValues(site: SiteConfig): Record<string, string> {
  return {
    appName: site.appName,
    tripAppName: `${site.appName} Trip`,
    linkOrigin: site.linkOrigin,
    linkHost: site.linkOrigin.replace(/^https?:\/\//, ''),
    linkBase: linkBase(site),
    linkPath: site.linkPath,
    scheme: site.scheme,
    appStoreUrl: site.appStoreUrl ?? '',
    mcpUrl: `${site.mcpOrigin}/mcp`,
    supportEmail: site.supportEmail,
    tripBundleId: bundleId(site, 'trip'),
    operator: OPERATOR,
    governingLaw: GOVERNING_LAW,
    policyDate: POLICY_DATE,
    policyDateText: new Intl.DateTimeFormat('en', {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${POLICY_DATE}T00:00:00Z`)),
  };
}

/** Settings that still hold a placeholder, to warn about at build time. */
export function placeholders(values: Readonly<Record<string, string>>): string[] {
  return Object.entries(values)
    .filter(([, value]) => value.startsWith('TODO'))
    .map(([name]) => name);
}
