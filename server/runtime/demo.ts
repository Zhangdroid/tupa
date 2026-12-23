import { webApps, workerFiles } from '../web/apps';

/** The public demo only hands out files. The server behind its pages is one of them. */
export default {
  async fetch(request: Request, env: { WEB: Parameters<typeof workerFiles>[0] }) {
    const page = await webApps(workerFiles(env.WEB))(request);
    return page ?? new Response('Not found', { status: 404 });
  },
};
