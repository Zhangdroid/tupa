import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite-plus';

/** An app of this repository, as its package.json describes it. */
export interface App {
  /** The name of its folder, which also names its icon and its status. */
  id: string;
  /** Where a server shows it. The home app has none. */
  path: string;
  name: Record<'en' | 'zh', string>;
  about: Record<'en' | 'zh', string>;
}
interface Described {
  path?: string;
  name: string;
  names?: Record<string, string>;
  about: Record<string, string>;
}

const folder = fileURLToPath(new URL('../../../', import.meta.url));
const iconOf = (id: string) => `${folder}${id}/public/icon.svg`;

/** Every app that a server shows, the home app first. A new folder in `apps` is in the list by itself. */
export const readApps = (): App[] =>
  readdirSync(folder)
    .toSorted()
    .flatMap((id) => {
      const file = `${folder}${id}/package.json`;
      if (!existsSync(file)) return [];
      const { tupa } = JSON.parse(readFileSync(file, 'utf8')) as { tupa?: Described | false };
      if (!tupa) return [];
      const { path = '', name, names, about } = tupa;
      const both = (words: Record<string, string> | undefined, other: string) => ({
        en: words?.['en'] ?? other,
        zh: words?.['zh-Hans'] ?? other,
      });
      return { id, path, name: both(names, name), about: both(about, about['en'] ?? '') };
    })
    .toSorted((a, b) => Number(!!a.path) - Number(!!b.path));

const NAME = 'virtual:apps';
/** Offers the list as a module, and the icons as `icons/<app>.svg`. */
export const apps = (): Plugin => ({
  name: 'apps',
  resolveId: (id) => (id === NAME ? `\0${NAME}` : undefined),
  load: (id) => (id === `\0${NAME}` ? `export default ${JSON.stringify(readApps())}` : undefined),
  generateBundle() {
    for (const { id } of readApps())
      this.emitFile({
        type: 'asset',
        fileName: `icons/${id}.svg`,
        source: readFileSync(iconOf(id)),
      });
  },
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const id = /^\/icons\/([a-z0-9-]+)\.svg$/.exec(request.url ?? '')?.[1];
      if (!id || !existsSync(iconOf(id))) return next();
      response.setHeader('Content-Type', 'image/svg+xml');
      response.end(readFileSync(iconOf(id)));
    });
  },
});
