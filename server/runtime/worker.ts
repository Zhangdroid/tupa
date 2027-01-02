import type { D1Database, Fetcher, R2Bucket } from '@cloudflare/workers-types';
import { collectUploads } from '../assets/routes';
import { workerReport } from './backup-report';
import { d1, r2 } from '../storage/cloudflare';
import { services, type Extensions } from '../core/extensions';
import { createApp } from '../api/app';
import { webApps, workerFiles } from '../web/apps';
import { processJobs } from '../memory/jobs';
import { bringLooks } from '../sharing/looks';
import { keepServerProblem } from '../core/problems';
import type { ModelEnv } from '../ai/config';
import { workersAI, type WorkersAI } from '../ai/workers-ai';
import type { MemoryEnv } from '../memory/engine';
import type { WorldEnv } from '../world/keys';
import type { StorageEnv } from '../storage/config';
interface Env extends ModelEnv, MemoryEnv, StorageEnv, WorldEnv {
  TUPA_ORIGIN?: string;
  TUPA_COPY_TARGETS?: string;
  TUPA_CONNECT_PAGE?: string;
  TUPA_PEPPER?: string;
  DB: D1Database;
  ASSETS?: R2Bucket;
  TUPA_BACKUP_REPORT?: R2Bucket;
  /** The built web apps, when they are deployed with the server. */
  WEB?: Fetcher;
  /** Bound only when the operator allowed a small model at Cloudflare. */
  AI?: WorkersAI;
  TUPA_CLOUDFLARE_AI_DAILY?: string;
  TUPA_BOOTSTRAP?: string;
  TUPA_SANDBOX?: string;
}
export function createWorker(configure?: (env: Env) => Extensions) {
  const apps = new WeakMap<Env, ReturnType<typeof createApp>>();
  function platform(env: Env) {
    if (env.TUPA_AI?.trim() === 'local')
      throw Error('A Worker cannot use the local model shortcut.');
    const parts = services(
      env,
      {
        metadata: () => d1(env.DB),
        objects: () => {
          if (!env.ASSETS) throw Error('missing_object_storage');
          return r2(env.ASSETS, env.TUPA_FILES_LIMIT_GB);
        },
        // Cloudflare itself leads nowhere but to the public web.
        outside: (input, init) => fetch(input, init),
      },
      configure?.(env),
    );
    return {
      ...parts,
      copyTargets: env.TUPA_COPY_TARGETS,
      host: {
        place: 'cloudflare',
        ...(env.TUPA_BACKUP_REPORT && { backups: () => workerReport(env.TUPA_BACKUP_REPORT!) }),
      },
      smallModel: env.AI && workersAI(env.AI, parts.db, env.TUPA_CLOUDFLARE_AI_DAILY),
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
      // Once a minute. A free account allows 50 database calls in one run, and a record needs three.
      const parts = platform(env);
      try {
        // Bringing a look to one trip takes about ten.
        await collectUploads(parts);
        const looks = await bringLooks(parts, 2);
        // A single record can involve several inference steps, reservations and
        // checkpoint writes. Leave room for these in a scheduled invocation.
        await processJobs(parts, parts.memory.checkpointedInference ? 1 : looks ? 4 : 8);
      } catch (error) {
        await keepServerProblem(parts, error, 'scheduled');
        throw error;
      }
    },
    async fetch(
      request: Request,
      env: Env,
      context?: { waitUntil(work: Promise<unknown>): void; passThroughOnException(): void },
    ) {
      const { WEB } = env;
      const page = WEB && (await webApps(workerFiles(WEB))(request));
      if (page) return page;
      let app = apps.get(env);
      if (!app) {
        app = createApp(platform(env));
        apps.set(env, app);
      }
      const response = await app.fetch(
        request,
        undefined,
        context && Object.assign(context, { props: {} }),
      );
      // Workers strips Content-Length from arbitrary streams. Media clients need the exact
      // transfer length for both open-ended ranges and resume after a lost connection.
      const size = response.headers.get('content-length');
      const { FixedLengthStream } = globalThis as typeof globalThis & {
        FixedLengthStream?: new (length: number) => ReadableWritablePair<Uint8Array, Uint8Array>;
      };
      if (
        FixedLengthStream &&
        response.ok &&
        response.body &&
        size &&
        response.headers.has('accept-ranges')
      ) {
        const pipe = new FixedLengthStream(Number(size));
        void response.body.pipeTo(pipe.writable).catch(() => {
          /* canceled seek or failed read */
        });
        return new Response(pipe.readable, response);
      }
      return response;
    },
  };
}
export default createWorker();
