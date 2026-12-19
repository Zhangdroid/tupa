// Every value that differs between deployments, in one place, so anyone can
// run their own Tupa by changing configuration only. The MCP Worker reads it
// from its environment; the app will read it at build time (Expo app.config)
// and pass it in. Nothing else may hard-code a domain, an Apple ID or a name.

export interface DeploymentConfig {
  /** Name shown in the assistant card and tool text, e.g. "Tupa". */
  appName: string;
  /** Origin of import links and universal links, e.g. "https://tupa.one". */
  linkOrigin: string;
  /** Path of import links on `linkOrigin`, e.g. "/i". */
  linkPath: string;
  /** Public origin of the MCP Worker, e.g. "https://mcp.tupa.one". */
  mcpOrigin: string;
  /** Bundle ID prefix; apps append their own name, e.g. "one.tupa" + ".trip". */
  bundleIdPrefix: string;
  /** CloudKit container shared by the apps, e.g. "iCloud.one.tupa". */
  iCloudContainer: string;
  /**
   * Apple Developer Team ID, needed for universal links and to sign the app.
   * Public: it appears in every apple-app-site-association file. Defaults to
   * Tupa's own only for Tupa's own bundle IDs; unset for any other prefix.
   */
  appleTeamId?: string | undefined;
  /**
   * Base URL of the cover photo proxy, which holds the Unsplash key and caches
   * searches, e.g. "https://tupa.one/api/photos". Empty: no photo search, and
   * covers keep their painted landscapes.
   */
  photosOrigin: string;
  /**
   * Base URL of the flight lookup, which finds a flight's airports and
   * scheduled times by its number, e.g. "https://tupa.one/api/flights". Empty:
   * no lookup, and flights are typed in by hand.
   */
  flightsOrigin: string;
  /**
   * Base URL of the weather at a destination, for the trip's briefing, e.g.
   * "https://tupa.one/api/weather". Empty: the briefing leaves weather out.
   */
  weatherOrigin: string;
}

export const DEFAULT_CONFIG: DeploymentConfig = {
  appName: 'Tupa',
  linkOrigin: 'https://tupa.one',
  linkPath: '/i',
  mcpOrigin: 'https://mcp.tupa.one',
  bundleIdPrefix: 'one.tupa',
  iCloudContainer: 'iCloud.one.tupa',
  appleTeamId: 'RD548YMR7R',
  photosOrigin: 'https://tupa.one/api/photos',
  flightsOrigin: 'https://tupa.one/api/flights',
  weatherOrigin: 'https://tupa.one/api/weather',
};

/** The environment variable for each setting. Unset or empty means the default. */
export const CONFIG_ENV = {
  appName: 'TUPA_APP_NAME',
  linkOrigin: 'TUPA_LINK_ORIGIN',
  linkPath: 'TUPA_LINK_PATH',
  mcpOrigin: 'TUPA_MCP_ORIGIN',
  bundleIdPrefix: 'TUPA_BUNDLE_ID_PREFIX',
  iCloudContainer: 'TUPA_ICLOUD_CONTAINER',
  appleTeamId: 'TUPA_APPLE_TEAM_ID',
  photosOrigin: 'TUPA_PHOTOS_ORIGIN',
  flightsOrigin: 'TUPA_FLIGHTS_ORIGIN',
  weatherOrigin: 'TUPA_WEATHER_ORIGIN',
} as const satisfies Record<keyof DeploymentConfig, string>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/**
 * Reads the configuration from environment variables, falling back to the
 * defaults. Throws a `ConfigError` that names the variable when a value is
 * malformed, so a bad deployment fails at once instead of making broken links.
 */
export function readConfig(env: Readonly<Record<string, unknown>> = {}): DeploymentConfig {
  const get = (key: keyof DeploymentConfig): string | undefined => {
    const value = env[CONFIG_ENV[key]];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };
  const bundleIdPrefix = get('bundleIdPrefix') ?? DEFAULT_CONFIG.bundleIdPrefix;
  const linkOrigin = origin(get('linkOrigin') ?? DEFAULT_CONFIG.linkOrigin, CONFIG_ENV.linkOrigin);
  // Set but empty turns a service off; unset, it is on the link domain.
  const service = (
    key: 'photosOrigin' | 'flightsOrigin' | 'weatherOrigin',
    path: string,
  ): string => {
    const value = env[CONFIG_ENV[key]];
    return typeof value === 'string' && value.trim() === ''
      ? ''
      : baseUrl(get(key) ?? `${linkOrigin}${path}`, CONFIG_ENV[key]);
  };
  const config: DeploymentConfig = {
    appName: get('appName') ?? DEFAULT_CONFIG.appName,
    linkOrigin,
    linkPath: get('linkPath') ?? DEFAULT_CONFIG.linkPath,
    mcpOrigin: origin(get('mcpOrigin') ?? DEFAULT_CONFIG.mcpOrigin, CONFIG_ENV.mcpOrigin),
    bundleIdPrefix,
    iCloudContainer: get('iCloudContainer') ?? `iCloud.${bundleIdPrefix}`,
    // A Team ID only means something with the bundle IDs it signs, so Tupa's
    // applies only to Tupa's own prefix.
    appleTeamId:
      get('appleTeamId') ??
      (bundleIdPrefix === DEFAULT_CONFIG.bundleIdPrefix ? DEFAULT_CONFIG.appleTeamId : undefined),
    photosOrigin: service('photosOrigin', '/api/photos'),
    flightsOrigin: service('flightsOrigin', '/api/flights'),
    weatherOrigin: service('weatherOrigin', '/api/weather'),
  };
  // ChatGPT shows tool status lines of at most 64 characters that include the name.
  if (config.appName.length > 32) fail(CONFIG_ENV.appName, 'must be at most 32 characters');
  if (!/^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/.test(config.linkPath)) {
    fail(CONFIG_ENV.linkPath, 'must be a path such as /i');
  }
  if (!/^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z][A-Za-z0-9-]*)+$/.test(config.bundleIdPrefix)) {
    fail(CONFIG_ENV.bundleIdPrefix, 'must be reverse DNS such as com.example');
  }
  if (!/^iCloud\.[A-Za-z0-9.-]+$/.test(config.iCloudContainer)) {
    fail(CONFIG_ENV.iCloudContainer, 'must start with "iCloud."');
  }
  if (config.appleTeamId !== undefined && !/^[A-Z0-9]{10}$/.test(config.appleTeamId)) {
    fail(CONFIG_ENV.appleTeamId, 'must be the 10-character Apple Team ID');
  }
  return config;
}

/** Base URL of import links, e.g. "https://tupa.one/i". */
export function linkBase(config: DeploymentConfig): string {
  return config.linkOrigin + config.linkPath;
}

/** Host of the universal-link domain, e.g. "tupa.one". */
export function linkHost(config: DeploymentConfig): string {
  return config.linkOrigin.replace(/^https?:\/\//, '');
}

/** The app's bundle ID, e.g. "one.tupa.trip". */
export function bundleId(config: DeploymentConfig, app: string): string {
  return `${config.bundleIdPrefix}.${app}`;
}

/** The Associated Domains entitlement for universal links, e.g. "applinks:tupa.one". */
export function associatedDomain(config: DeploymentConfig): string {
  return `applinks:${linkHost(config)}`;
}

/**
 * The apple-app-site-association document that makes import links open the
 * app, or `undefined` when no Team ID is configured. The link path matches
 * with or without a trailing part; the payload sits in the fragment.
 */
export function appleAppSiteAssociation(
  config: DeploymentConfig,
  apps: readonly string[] = ['trip'],
): object | undefined {
  if (config.appleTeamId === undefined) return undefined;
  return {
    applinks: {
      details: [
        {
          appIDs: apps.map((app) => `${config.appleTeamId}.${bundleId(config, app)}`),
          components: [{ '/': config.linkPath }, { '/': `${config.linkPath}/*` }],
        },
      ],
    },
  };
}

/**
 * Accepts an HTTPS origin, or HTTP for local development, and returns it
 * lower-cased without a trailing slash. Parsed by hand: React Native's URL is
 * incomplete, and core runs there too.
 */
function origin(value: string, variable: string): string {
  const match = /^(https?):\/\/([A-Za-z0-9.-]+)(:\d{1,5})?\/?$/.exec(value);
  if (!match) return fail(variable, 'must be an origin with no path, such as https://example.com');
  const [, scheme, host, port = ''] = match as unknown as [string, string, string, string?];
  const local = host === 'localhost' || host === '127.0.0.1';
  if (scheme !== 'https' && !local) fail(variable, 'must use https');
  return `${scheme}://${host.toLowerCase()}${port}`;
}

/** An HTTPS URL that may have a path, without a trailing slash; HTTP only for local development. */
function baseUrl(value: string, variable: string): string {
  const match = /^(https?):\/\/([A-Za-z0-9.-]+)(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/.exec(value);
  if (!match) return fail(variable, 'must be a URL such as https://example.com/api/photos');
  const [, scheme, host, port = '', path = ''] = match as unknown as [
    string,
    string,
    string,
    string?,
    string?,
  ];
  const local = host === 'localhost' || host === '127.0.0.1';
  if (scheme !== 'https' && !local) fail(variable, 'must use https');
  return `${scheme}://${host.toLowerCase()}${port}${path.replace(/\/+$/, '')}`;
}

function fail(variable: string, problem: string): never {
  throw new ConfigError(`${variable} ${problem}.`);
}
