import type { D1Database, Fetcher, R2Bucket } from '@cloudflare/workers-types';
import { d1, r2 } from '../storage/cloudflare';
import { services, type Extensions } from '../core/extensions';
import { createApp } from '../api/app';
import { webApps } from '../web/apps';
import { processJobs } from '../memory/jobs';
import type { ModelEnv } from '../ai/config';
import type { MemoryEnv } from '../memory/engine';
import type { WorldEnv } from '../world/keys';
import type { StorageEnv } from '../storage/config';
interface Env extends ModelEnv, MemoryEnv, StorageEnv, WorldEnv {
  TUPA_ORIGIN?: string;
  TUPA_CONNECT_PAGE?: string;
  TUPA_PEPPER?: string;
  DB: D1Database;
  ASSETS?: R2Bucket;
  /** The built web apps, when they are deployed with the server. */
  WEB?: Fetcher;
  TUPA_BOOTSTRAP?: string;
  TUPA_SANDBOX?: string;
}
export function createWorker(configure?: (env: Env) => Extensions) {
  const apps = new WeakMap<Env, ReturnType<typeof createApp>>();
  function platform(env: Env) {
    if (env.TUPA_AI?.trim() === 'local')
      throw Error('A Worker cannot use the local model shortcut.');
    return {
      ...services(
        env,
        {
          metadata: () => d1(env.DB),
          objects: () => {
            if (!env.ASSETS) throw Error('missing_object_storage');
            return r2(env.ASSETS);
          },
        },
        configure?.(env),
      ),
      registration: 'closed' as const,
      passwordIterations: 100000,
      origin: env.TUPA_ORIGIN,
      connectPage: env.TUPA_CONNECT_PAGE,
      pepper: env.TUPA_PEPPER,
      bootstrap: env.TUPA_BOOTSTRAP,
      sandbox: env.TUPA_SANDBOX === 'true',
    };
  }
  return {
    async scheduled(_event: unknown, env: Env) {
      await processJobs(platform(env), 2);
    },
    async fetch(
      request: Request,
      env: Env,
      context?: { waitUntil(work: Promise<unknown>): void; passThroughOnException(): void },
    ) {
      const { WEB } = env;
      const page =
        WEB &&
        (await webApps(async (path) => {
          const file = (await WEB.fetch(new URL(path, request.url).href, {
            method: request.method,
            headers: { 'If-None-Match': request.headers.get('If-None-Match') ?? '' },
          })) as unknown as Response;
          return file.status === 200 || file.status === 304 ? file : undefined;
        })(request));
      if (page) return page;
      let app = apps.get(env);
      if (!app) {
        app = createApp(platform(env));
        apps.set(env, app);
      }
      return app.fetch(request, undefined, context && Object.assign(context, { props: {} }));
    },
  };
}
export default createWorker();
