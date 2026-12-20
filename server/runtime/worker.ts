import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { d1, r2 } from '../storage/cloudflare';
import { services, type Extensions } from '../core/extensions';
import { createApp } from '../api/app';
import type { ModelEnv } from '../ai/config';
interface Env extends ModelEnv {
  TUPA_ORIGIN?: string;
  TUPA_PEPPER?: string;
  DB: D1Database;
  ASSETS: R2Bucket;
  TUPA_BOOTSTRAP?: string;
}
export function createWorker(configure?: (env: Env) => Extensions) {
  const apps = new WeakMap<Env, ReturnType<typeof createApp>>();
  return {
    fetch(request: Request, env: Env) {
      let app = apps.get(env);
      if (!app) {
        if (env.TUPA_AI?.trim() === 'local')
          throw Error('A Worker cannot use the local model shortcut.');
        app = createApp({
          ...services(
            env,
            { metadata: () => d1(env.DB), objects: () => r2(env.ASSETS) },
            configure?.(env),
          ),
          registration: 'closed',
          passwordIterations: 100000,
          origin: env.TUPA_ORIGIN,
          pepper: env.TUPA_PEPPER,
          bootstrap: env.TUPA_BOOTSTRAP,
        });
        apps.set(env, app);
      }
      return app.fetch(request);
    },
  };
}
export default createWorker();
