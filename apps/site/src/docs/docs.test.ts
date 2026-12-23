import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { type Doc, type DocPiece, read } from './markdown';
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
/** The texts of a piece, which may be a step under a picture. */
const wordsOf = (piece: DocPiece) =>
  'html' in piece ? [piece.html] : 'steps' in piece ? piece.steps.map(({ html }) => html) : [];
const picturesOf = ({ parts }: Doc) =>
  parts.flatMap(({ beside, body }) => [
    ...(beside ? [`shot:${beside.name}`] : []),
    ...body.flatMap((piece) =>
      'shot' in piece
        ? [`shot:${piece.shot.name}`]
        : 'draw' in piece
          ? [`draw:${piece.draw.name}`]
          : 'steps' in piece
            ? piece.steps.map(({ name }) => `shot:${name}`)
            : [],
    ),
  ]);
const partsOf = (docs: typeof en, name: string) => docs.get(name)?.parts.map(({ id }) => id);

test('every page is in the list and has the same parts in both languages', () => {
  expect([...en.keys()].sort()).toEqual([...DOC_NAMES].sort());
  for (const name of DOC_NAMES) expect(partsOf(zh, name), name).toEqual(partsOf(en, name));
});

test('no part has the id of a part of the home page, which has its own styles', () => {
  // These pages load the styles of the home page too.
  const taken = new Set(
    [...readFileSync(here('../style.css'), 'utf8').matchAll(/#([a-z][\w-]*)(?=[^;{}]*\{)/g)].map(
      ([, id]) => id,
    ),
  );
  expect(taken).toContain('home');
  for (const { parts } of en.values())
    for (const { id } of parts) expect(taken, id).not.toContain(id);
});

test('every link leads to a page, a part or a file that exists', () => {
  for (const docs of [en, zh])
    for (const [name, { parts }] of docs)
      for (const { body } of parts)
        for (const html of body.flatMap(wordsOf)) {
          for (const [, link = ''] of html.matchAll(/href="([^"]+)"/g)) {
            const [, kind, target = '', part] = /^(\w*):?([^#]*)#?(.*)$/.exec(link)!;
            const where = `${name}: ${link}`;
            if (kind === 'https') continue;
            if (kind === 'repo')
              expect(existsSync(here(`../../../../${target}`)), where).toBe(true);
            else if (kind === 'page')
              expect(['apps', 'install', 'support', 'privacy', 'terms', 'i'], where).toContain(
                target,
              );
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

test('every picture is there, in both languages, and none is left over', () => {
  const taken = new Set(readdirSync(here('shots')).filter((file) => file.endsWith('.webp')));
  // The start page has these two in its drawing.
  const used = new Set(['shot:home', 'shot:trip-start']);
  for (const name of DOC_NAMES) {
    const pictures = picturesOf(en.get(name)!);
    expect(picturesOf(zh.get(name)!), name).toEqual(pictures);
    for (const picture of pictures) used.add(picture);
  }
  const shots = [...used].filter((one) => one.startsWith('shot:')).map((one) => one.slice(5));
  for (const name of shots)
    for (const lang of ['en', 'zh']) expect(taken, name).toContain(`${name}.${lang}.light.webp`);
  expect(new Set([...taken].map((file) => file.split('.')[0]))).toEqual(new Set(shots));
});

test('parts of the connector guide that others link to are still there', () => {
  expect(partsOf(en, 'trip-connector')).toEqual(expect.arrayContaining(MOVED));
});
