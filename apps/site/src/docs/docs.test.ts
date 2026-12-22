import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { read } from './markdown';
import { DOC_NAMES, type DocName, MOVED } from './names';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const pages = (lang: string) =>
  new Map(
    readdirSync(here(lang)).map((file) => [
      file.replace('.md', ''),
      read(readFileSync(here(`${lang}/${file}`), 'utf8'), `${lang}/${file}`),
    ]),
  );
const [en, zh] = [pages('en'), pages('zh')];
const partsOf = (docs: typeof en, name: string) => docs.get(name)?.parts.map(({ id }) => id);

test('every page is in the list and has the same parts in both languages', () => {
  expect([...en.keys()].sort()).toEqual([...DOC_NAMES].sort());
  for (const name of DOC_NAMES) expect(partsOf(zh, name), name).toEqual(partsOf(en, name));
});

test('every link leads to a page, a part or a file that exists', () => {
  for (const docs of [en, zh])
    for (const [name, { parts }] of docs)
      for (const { body } of parts)
        for (const piece of body) {
          if (!('html' in piece)) continue;
          for (const [, link = ''] of piece.html.matchAll(/href="([^"]+)"/g)) {
            const [, kind, target = '', part] = /^(\w*):?([^#]*)#?(.*)$/.exec(link)!;
            const where = `${name}: ${link}`;
            if (kind === 'https') continue;
            if (kind === 'repo')
              expect(existsSync(here(`../../../../${target}`)), where).toBe(true);
            else if (kind === 'page')
              expect(['support', 'privacy', 'terms', 'i'], where).toContain(target);
            else if (kind === 'home') expect(['agents', 'apps', 'start'], where).toContain(target);
            else {
              expect(['docs', ''], where).toContain(kind);
              const page = (kind ? target : name) as DocName;
              expect(DOC_NAMES, where).toContain(page);
              if (part) expect(partsOf(docs, page), where).toContain(part);
            }
          }
        }
});

test('parts of the connector guide that others link to are still there', () => {
  expect(partsOf(en, 'trip-connector')).toEqual(expect.arrayContaining(MOVED));
});
