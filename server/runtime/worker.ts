import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { d1, r2 } from '../storage/cloudflare';
import { services, type Extensions } from '../core/extensions';
import { createApp } from '../api/app';
import { processJobs } from '../memory/jobs';
import type { ModelEnv } from '../ai/config';
import type { MemoryEnv } from '../memory/engine';
import type { StorageEnv } from '../storage/config';
interface Env extends ModelEnv, MemoryEnv, StorageEnv {
  TUPA_ORIGIN?: string;
  TUPA_CONNECT_PAGE?: string;
  TUPA_PEPPER?: string;
  DB: D1Database;
  ASSETS?: R2Bucket;
  TUPA_BOOTSTRAP?: string;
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
    };
  }
  return {
    async scheduled(_event: unknown, env: Env) {
      await processJobs(platform(env), 2);
    },
    fetch(request: Request, env: Env) {
      let app = apps.get(env);
      if (!app) {
        app = createApp(platform(env));
        apps.set(env, app);
      }
      return app.fetch(request);
    },
  };
}
export default createWorker();
