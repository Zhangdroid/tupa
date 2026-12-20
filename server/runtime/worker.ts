import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { cloudflare } from '../storage/cloudflare';
import { createApp } from '../api/app';
interface Env {
  TUPA_ORIGIN?: string;
  TUPA_PEPPER?: string;
  DB: D1Database;
  ASSETS: R2Bucket;
  TUPA_BOOTSTRAP?: string;
}
const apps = new WeakMap<Env, ReturnType<typeof createApp>>();
export default {
  fetch(request: Request, env: Env) {
    let app = apps.get(env);
    if (!app) {
      app = createApp({
        ...cloudflare(env.DB, env.ASSETS),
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
