import type { WorldLandmark } from '@tupa/schemas/world';
import { z } from 'zod';
import { type LandmarkSource, readJson } from './contracts';

/** Wikimedia asks for a client name. This one says nothing about who runs the server. */
const headers = { 'User-Agent': 'self-hosted-travel-app/1.0' };
/** Editions that can introduce a place. Anything else reads English. */
const editions = ['en', 'zh', 'ja', 'ko', 'fr', 'de', 'es'];
const labelLanguages = 'en|zh|zh-hans|zh-hant|zh-cn|zh-tw|ja|ko|de|es|fr';

const nearby = z.object({
  query: z.object({ geosearch: z.array(z.object({ title: z.string() })) }),
});
const word = z.object({ value: z.string() });
const entities = z.object({
  entities: z.record(
    z.string(),
    z.object({
      labels: z.record(z.string(), word).optional(),
      aliases: z.record(z.string(), z.array(word)).optional(),
      sitelinks: z.record(z.string(), z.object({ title: z.string() })).optional(),
    }),
  ),
});
const leadImage = z.object({
  query: z.object({ pages: z.array(z.object({ pageimage: z.string().optional() })) }),
});
const imageInfo = z.object({
  query: z.object({
    pages: z.array(
      z.object({
        imageinfo: z
          .array(
            z.object({
              thumburl: z.string(),
              thumbwidth: z.number(),
              thumbheight: z.number(),
              descriptionurl: z.string(),
              extmetadata: z.record(z.string(), z.object({ value: z.coerce.string() })),
            }),
          )
          .optional(),
      }),
    ),
  }),
});
const lead = z.object({
  type: z.string(),
  extract: z.string().optional(),
  content_urls: z.object({ desktop: z.object({ page: z.string() }) }).optional(),
});

/** Letters and digits only, so that "Ryōan-ji" and "Ryoanji" are the same name. */
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

const isAt = (address: string, host: string) => {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  return url?.protocol === 'https:' && (url.hostname === host || url.hostname.endsWith(`.${host}`));
};

/**
 * A photo of a sight and a few lines about it, from Wikipedia and Wikimedia Commons. It needs no
 * key. A name has to match exactly one article near the place, so a dinner never gets the photo of
 * the temple beside it.
 */
export function wikimedia(transport: typeof fetch = fetch): LandmarkSource {
  const ask = <T>(host: string, shape: z.ZodType<T>, params: Record<string, string>) => {
    const url = new URL('/w/api.php', `https://${host}`);
    url.search = new URLSearchParams({
      format: 'json',
      formatversion: '2',
      action: 'query',
      ...params,
    }).toString();
    return readJson(transport, url, headers).then((answer) => shape.parse(answer));
  };

  async function article(name: string, latitude: number, longitude: number, edition: string) {
    const near = await ask('www.wikidata.org', nearby, {
      list: 'geosearch',
      gscoord: `${latitude}|${longitude}`,
      gsradius: '1400',
      gslimit: '50',
    });
    const ids = near.query.geosearch.map(({ title }) => title);
    if (!ids.length) return undefined;
    const known = await ask('www.wikidata.org', entities, {
      action: 'wbgetentities',
      ids: ids.join('|'),
      props: 'labels|aliases|sitelinks',
      languages: labelLanguages,
      sitefilter: [...new Set(['enwiki', `${edition}wiki`])].join('|'),
    });
    const wanted = plain(name);
    const matches = Object.values(known.entities).flatMap(({ labels, aliases, sitelinks }) => {
      const english = sitelinks?.enwiki?.title;
      if (!english) return [];
      const names = [
        english,
        ...Object.values(labels ?? {}).map(({ value }) => value),
        ...Object.values(aliases ?? {}).flatMap((list) => list.map(({ value }) => value)),
      ];
      return names.some((one) => plain(one) === wanted)
        ? [{ english, local: sitelinks[`${edition}wiki`]?.title }]
        : [];
    });
    return matches.length === 1 ? matches[0] : undefined;
  }

  /** Only photos under a license that asks for no more than the credit an app shows. */
  async function photo(title: string): Promise<WorldLandmark['photo']> {
    const { query } = await ask('en.wikipedia.org', leadImage, {
      titles: title,
      prop: 'pageimages',
      piprop: 'name',
      pilicense: 'free',
    });
    const file = query.pages[0]?.pageimage;
    if (!file || !/\.(jpe?g|png|webp)$/i.test(file) || /logo|map|flag/i.test(file)) return;
    const found = await ask('commons.wikimedia.org', imageInfo, {
      titles: `File:${file}`,
      prop: 'imageinfo',
      iiprop: 'extmetadata|url',
      iiurlwidth: '960',
      iiextmetadatafilter: 'LicenseShortName|Artist|LicenseUrl',
    });
    const info = found.query.pages[0]?.imageinfo?.[0];
    if (!info) return;
    const { LicenseShortName, LicenseUrl, Artist } = info.extmetadata;
    const license = LicenseShortName?.value ?? '';
    const licenseUrl = LicenseUrl?.value.replace(/^http:/, 'https:') ?? '';
    const author = (Artist?.value ?? '')
      .replace(/<[^>]*>/g, '')
      .replaceAll('&amp;', '&')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      !/^(CC BY(-SA)? |CC0)/.test(license) ||
      !isAt(licenseUrl, 'creativecommons.org') ||
      !isAt(info.descriptionurl, 'wikimedia.org') ||
      !isAt(info.thumburl, 'wikimedia.org') ||
      !author ||
      author.length > 120
    )
      return;
    return {
      url: info.thumburl,
      // One of the sizes Wikimedia keeps ready.
      smallUrl: info.thumburl.replace('/960px-', '/250px-'),
      width: Math.round(info.thumbwidth),
      height: Math.round(info.thumbheight),
      author,
      license,
      licenseUrl,
      sourceUrl: info.descriptionurl,
    };
  }

  async function summary(
    title: string,
    edition: string,
    language: string,
  ): Promise<WorldLandmark['summary']> {
    const path = `/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
    const found = lead.parse(
      await readJson(transport, new URL(path, `https://${edition}.wikipedia.org`), {
        ...headers,
        'Accept-Language': language,
      }),
    );
    // Where Wikipedia leaves out what stood in brackets, its spaces stay behind.
    const text = (found.extract ?? '')
      .replace(/ {2,}/g, ' ')
      .replace(/ +([,.;，。、；])/g, '$1')
      .trim();
    const url = found.content_urls?.desktop.page ?? '';
    return found.type === 'standard' && text.length >= 40 && isAt(url, 'wikipedia.org')
      ? { text: text.slice(0, 1200), url }
      : undefined;
  }

  return {
    name: 'Wikipedia',
    async find({ name, latitude, longitude, language }) {
      const base = language.split('-')[0]!.toLowerCase();
      const edition = editions.includes(base) ? base : 'en';
      const page = await article(name, latitude, longitude, edition);
      if (!page) return null;
      const introduction = async () => {
        const own = page.local
          ? await summary(page.local, edition, language.toLowerCase()).catch(() => undefined)
          : undefined;
        return own ?? summary(page.english, 'en', 'en');
      };
      const [picture, words] = await Promise.all([
        photo(page.english),
        introduction().catch(() => undefined),
      ]);
      return { ...(picture && { photo: picture }), ...(words && { summary: words }) };
    },
  };
}
