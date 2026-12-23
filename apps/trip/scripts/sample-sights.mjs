// Looks up the photos and texts of the sights in the sample trips and keeps them in `shared`, so
// that a demo without a server shows them too. It asks Wikipedia and Wikimedia Commons in the way
// the server does. Run `node apps/trip/scripts/sample-sights.mjs` after a change to the samples,
// or name the languages to look up, such as `ja ko`.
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

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** Wikimedia asks scripts to go slowly: one request at a time, and a break when it says so. */
let last = Promise.resolve();
/** The sight that is being looked up, if `known` says more about it. */
let current;
const json = (value) => Promise.resolve(new Response(JSON.stringify(value)));
const source = wikimedia((url, options) => {
  const { searchParams } = new URL(url);
  if (current?.item && searchParams.get('list') === 'geosearch')
    return json({ query: { geosearch: [{ title: current.item }] } });
  if (current?.photo && searchParams.get('prop') === 'pageimages')
    return json({ query: { pages: [{ pageimage: current.photo }] } });
  const answer = last.then(async () => {
    for (let attempt = 1; ; attempt++) {
      await wait(1000);
      const response = await fetch(url, { headers: options?.headers });
      if (response.status !== 429 || attempt === 6) return response;
      const pause = Number(response.headers.get('retry-after')) || 20 * attempt;
      console.log(`Waiting ${pause} seconds, as ${new URL(url).host} asks.`);
      await wait(pause * 1000);
    }
  });
  last = answer.catch(() => {});
  return answer;
});

/** An idea has no position, and its name says what to do there: trip, idea, sight, position. */
const ideas = [
  [0, 0, "Philosopher's Walk", 35.0216, 135.7944],
  [0, 2, 'Kifune Shrine', 35.1217, 135.7628],
  [1, 0, 'Cabo da Roca', 38.7805, -9.4989],
  [2, 0, 'Majorelle Garden', 31.6417, -8.0031],
];

/**
 * What the lookup cannot know: the article that is meant, its Wikidata item when the search by
 * position misses it, and a photo from Commons where the article leads with a weaker one.
 */
const known = {
  'Arashiyama bamboo grove': {
    photo: '2021 Sagano Bamboo forest in Arashiyama, Kyoto, Japan.jpg',
  },
  'Ryōan-ji': { item: 'Q587371' },
  'Ride tram 28': {
    name: 'Trams in Lisbon',
    item: 'Q149629',
    photo: 'Tram 28; Lisbon (5282021178).jpg',
  },
  'São Jorge Castle': { photo: 'Castelo de São Jorge, Lisboa 34.jpg' },
  'Gulbenkian Museum': {
    name: 'Calouste Gulbenkian Museum',
    item: 'Q211262',
    photo: '2019-05-16 18-41-39 PT Lisbon JHe K70 (54088789241).jpg',
  },
  Gullfoss: { item: 'Q38519' },
  Seljalandsfoss: { item: 'Q777882' },
  Skógafoss: { item: 'Q1130718' },
  Reynisfjara: { photo: 'The Peak of Reynisfjall (44789358445).jpg' },
  Jökulsárlón: { item: 'Q511933' },
  'Northern lights': { name: 'Aurora', item: 'Q40609', photo: 'Church of light.jpg' },
  'Blue Lagoon': {
    name: 'Blue Lagoon (geothermal spa)',
    item: 'Q886946',
    photo: 'Blue Lagoon with Þorbjörn, Iceland, 20230430 1626 3692.jpg',
  },
  'Walk from Fira to Oia': { name: 'Oia, Greece', item: 'Q1655349' },
  'Akrotiri excavations': { name: 'Akrotiri (prehistoric city)', item: 'Q421232' },
  'The Portara at sunset': { name: 'Temple of Apollo (Naxos)', item: 'Q2104990' },
  'Swim at Agios Prokopios': {
    name: 'Agios Prokopios',
    item: 'Q16322618',
    photo: "Spiaggia di Agios Prokopios, guardando verso l'isola di Paros - panoramio.jpg",
  },
};

/** The English names of the sights. A sight is looked up by it in every language. */
const names = (await sightsOf('en')).map(({ name }) => name);

async function sightsOf(language) {
  const trips = JSON.parse(await readFile(file(`../shared/samples.${language}.json`), 'utf8'));
  return [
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
}

const languages = process.argv.slice(2);
if (!languages.length) languages.push('en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr', 'de', 'es');
for (const language of languages) {
  const wanted = await sightsOf(language);
  const sights = {};
  for (const [index, { title, latitude, longitude }] of wanted.entries()) {
    current = known[names[index]];
    const name = current?.name ?? names[index];
    const found = await source
      .find({ name, latitude, longitude, language })
      .catch((error) => console.log(`${title}: ${error.message}`));
    console.log(`${title}: ${found?.photo ? 'photo' : '-'} ${found?.summary ? 'text' : '-'}`);
    if (found?.photo || found?.summary) sights[title] = found;
  }
  const target = file(`../shared/sights.${language}.json`);
  await writeFile(target, `${JSON.stringify(sights, null, 2)}\n`);
}
