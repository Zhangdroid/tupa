import { webApps, workerFiles } from '../web/apps';

/**
 * The public demo only hands out files. The server behind its pages is one of them. Cloudflare
 * answers for a file by itself, so this is only asked for addresses inside an app.
 */
export default {
  async fetch(request: Request, env: { WEB: Parameters<typeof workerFiles>[0] }) {
    const files = workerFiles(env.WEB);
    // There the page of a folder has the address of the folder.
    const page = await webApps((path, asked) => files(path.replace(/\/index\.html$/, '/'), asked))(
      request,
    );
    return page ?? new Response('Not found', { status: 404 });
  },
};
