import type { DemoSituation } from '@tupa/account/demo';
import type { Platform } from '../../../server/core/platform';
import { modelAt, refusingModel } from './answers';
import { brokenWorld, sampleWorld } from './world';

/** Which library a situation shows. `everyday` and the ones like it are the same server on other days. */
export type Library = 'full' | 'empty' | 'setup';

interface Situation {
  library: Library;
  /** Bytes of files that are only counted. They stand for what an owner has after some years. */
  more: number;
  platform: Partial<Platform>;
}

/** Proves that a server is one's own while it has no account. */
export const bootstrap = 'example-setup-key';
/** The parts that stay the same through every restart. */
export const fixed = (origin: string, platform: Partial<Platform>): Partial<Platform> => ({
  pepper: 'tupa-demo',
  registration: 'invite',
  bootstrap,
  connectPage: `${origin}/connect`,
  ...platform,
});

const services: Partial<Platform> = { world: sampleWorld, assistantFetch: modelAt(35) };

/** On Cloudflare without a paid plan, with what its free plan covers. */
const cloudflare = (records: number): Partial<Platform> => ({
  ...services,
  host: { place: 'cloudflare' },
  names: { records: 'D1', files: 'R2' },
  included: { records: 500e6, files: 10e9 },
  // It stops a little before the plan does.
  fileLimit: async () => 9e9,
  recordBytes: async () => records,
});

/** On a computer at home, where everything is on one disk. */
const home = (free: number, total: number, records: number): Partial<Platform> => ({
  ...services,
  host: { place: 'local', disk: async () => ({ free, total }) },
  names: { records: 'SQLite', files: 'Local disk' },
  included: {},
  fileLimit: async (stored) => stored + free - 2e9,
  recordBytes: async () => records,
});

export const situations: Record<DemoSituation, Situation> = {
  everyday: { library: 'full', more: 2.4e9, platform: cloudflare(38e6) },
  home: { library: 'full', more: 186e9, platform: home(1.62e12, 2e12, 212e6) },
  'disk-low': { library: 'full', more: 341e9, platform: home(3.1e9, 500e9, 212e6) },
  'plan-low': { library: 'full', more: 8.7e9, platform: cloudflare(471e6) },
  failing: {
    library: 'full',
    more: 2.4e9,
    platform: {
      ...cloudflare(38e6),
      world: brokenWorld,
      assistantFetch: refusingModel,
    },
  },
  empty: { library: 'empty', more: 0, platform: cloudflare(1.2e6) },
  setup: { library: 'setup', more: 0, platform: cloudflare(1.1e6) },
};
