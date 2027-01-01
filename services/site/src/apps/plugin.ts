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

const folder = fileURLToPath(new URL('../../../../apps/', import.meta.url));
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
/**
 * What one sees through the arch of an icon, for the window of the app: the part of the picture that
 * the arch cuts out, without the arch and the plate around it.
 */
export const viewOf = (icon: string) =>
  icon
    .replace(
      /viewBox="[^"]*" width="\d+" height="\d+"/,
      'viewBox="25 7 50 75" width="400" height="600"',
    )
    .replace(' clip-path="url(#arch)"', '');
const FILES = {
  icons: (id: string) => readFileSync(iconOf(id), 'utf8'),
  views: (id: string) => viewOf(readFileSync(iconOf(id), 'utf8')),
};

/** Offers the list as a module, the icons as `icons/<app>.svg` and what is in them as `views/<app>.svg`. */
export const apps = (): Plugin => ({
  name: 'apps',
  resolveId: (id) => (id === NAME ? `\0${NAME}` : undefined),
  load: (id) => (id === `\0${NAME}` ? `export default ${JSON.stringify(readApps())}` : undefined),
  generateBundle() {
    for (const { id } of readApps())
      for (const [name, read] of Object.entries(FILES))
        this.emitFile({ type: 'asset', fileName: `${name}/${id}.svg`, source: read(id) });
  },
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const [, kind, id] = /^\/(icons|views)\/([a-z0-9-]+)\.svg$/.exec(request.url ?? '') ?? [];
      if (!id || !existsSync(iconOf(id))) return next();
      response.setHeader('Content-Type', 'image/svg+xml');
      response.end(FILES[kind as keyof typeof FILES](id));
    });
  },
});
