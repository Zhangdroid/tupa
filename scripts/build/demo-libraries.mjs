// Writes the examples of the demo while it is built, one library for each language, so that no
// visitor waits for them, and returns what each page does before its own code. See docs/operate/demo.md.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';

export async function prepareDemo({ output, build }) {
  const server = await createServer({
    configFile: false,
    root: resolve('services/demo'),
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  const outside = globalThis.fetch;
  // The files of the examples lie in the site. Nothing else is asked for.
  globalThis.fetch = async (path) => {
    if (typeof path !== 'string') throw Error('Expected a local sample path.');
    const [, app, ...rest] = path.split('/');
    const file =
      app === 'demo' ? join('services/demo/public', path) : join('apps', app, 'public', ...rest);
    // Only some apps are built on each CI runner. Their records can still refer to a
    // photo, article or book from any other app. Ship the exact files the library reads.
    const published = join(output, path);
    if (app !== 'demo' && !existsSync(published)) {
      if (!/^\/[a-z][a-z0-9-]*\/samples\//.test(path) || rest.includes('..'))
        throw Error(`Unexpected sample path ${path}`);
      mkdirSync(dirname(published), { recursive: true });
      copyFileSync(file, published);
    }
    return new Response(readFileSync(file));
  };
  try {
    const { prepare } = await server.ssrLoadModule('/src/prepare.ts');
    const { libraryName, preparedAddress } = await server.ssrLoadModule('/src/prepared.ts');
    const { languages } = await server.ssrLoadModule('@tupa/account/languages');
    const kinds = [
      ...languages.flatMap((locale) => [
        [locale, {}],
        [locale, { isEmpty: true }],
      ]),
      // The checks also look at the template of a new app, in every language.
      ...languages.map((locale) => [locale, { app: '/sample/' }]),
    ];
    for (const [locale, options] of kinds) {
      const file = join(output, preparedAddress(build, libraryName(locale, options)));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, await prepare(locale, options));
    }
    const { welcomeScript } = await server.ssrLoadModule('/src/welcome.ts');
    const engine = readdirSync(join(output, 'demo/assets')).filter((name) =>
      name.endsWith('.wasm'),
    );
    const script = welcomeScript(
      engine.map((name) => `/demo/assets/${name}`),
      Object.fromEntries(
        languages.map((locale) => [locale, preparedAddress(build, libraryName(locale, {}))]),
      ),
    );
    if (/<\/script/i.test(script)) throw Error('The first words would end their own script.');
    return script;
  } finally {
    globalThis.fetch = outside;
    await server.close();
  }
}
