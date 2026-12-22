// Looks up the photos and texts of the sights in the sample trips and keeps them in `shared`, so
// that a demo without a server shows them too. It asks Wikipedia and Wikimedia Commons in the way
// the server does. Run `node apps/trip/scripts/sample-sights.mjs` after a change to the samples.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const { outputFiles } = await build({
  entryPoints: [file('../../../server/world/wikimedia.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
});
const { wikimedia } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);
const source = wikimedia();

/** An idea has no position, and its name says what to do there: trip, idea, sight, position. */
const ideas = [
  [0, 0, "Philosopher's Walk", 35.0216, 135.7944],
  [0, 2, 'Kifune Shrine', 35.1217, 135.7628],
  [1, 0, 'Cabo da Roca', 38.7805, -9.4989],
  [2, 0, 'Majorelle Garden', 31.6417, -8.0031],
];

for (const language of ['en', 'zh-Hans']) {
  const trips = JSON.parse(await readFile(file(`../shared/samples.${language}.json`), 'utf8'));
  const wanted = [
    ...trips.flatMap(({ plans = [] }) =>
      plans
        .filter(({ kind, latitude }) => kind === 'activity' && latitude !== undefined)
        .map((plan) => ({ title: plan.title, name: plan.title, ...plan })),
    ),
    ...ideas.map(([trip, idea, name, latitude, longitude]) => ({
      title: trips[trip].ideas[idea].name,
      name,
      latitude,
      longitude,
    })),
  ];
  const sights = {};
  for (const { title, name, latitude, longitude } of wanted) {
    const found = await source
      .find({ name, latitude, longitude, language })
      .catch((error) => console.log(`${title}: ${error.message}`));
    console.log(`${title}: ${found?.photo ? 'photo' : '-'} ${found?.summary ? 'text' : '-'}`);
    if (found?.photo || found?.summary) sights[title] = found;
    // Wikimedia asks scripts to go slowly.
    await new Promise((done) => setTimeout(done, 400));
  }
  const target = file(`../shared/sights.${language}.json`);
  await writeFile(target, `${JSON.stringify(sights, null, 2)}\n`);
}
