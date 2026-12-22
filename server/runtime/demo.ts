import { webApps, workerFiles } from '../web/apps';

/** The public demo: only the files of the web apps. It has no API, database or secret. */
export default {
  async fetch(request: Request, env: { WEB: Parameters<typeof workerFiles>[0] }) {
    const page = await webApps(workerFiles(env.WEB))(request);
    return page ?? new Response('Not found', { status: 404 });
  },
};
