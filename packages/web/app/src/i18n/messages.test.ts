import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vite-plus/test';
import { TYPE, parse, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { languages, matchLanguage } from '@tupa/account/languages';

const root = new URL('../../../../../', import.meta.url);
const folders = [
  'packages/shared/messages',
  'packages/shared/messages/assistant',
  'scripts/new-app/template/shared/messages',
  ...readdirSync(new URL('apps', root))
    .flatMap((app) => [`apps/${app}/messages`, `apps/${app}/shared/messages`])
    .filter((folder) => existsSync(new URL(folder, root))),
];

type Tree = { [key: string]: string | Tree };
const flatten = (tree: Tree, prefix = ''): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[prefix + key, value] as [string, string]]
      : flatten(value, `${prefix}${key}.`),
  );
const variables = (elements: MessageFormatElement[]): string[] =>
  elements.flatMap((el) => {
    if (el.type === TYPE.literal || el.type === TYPE.pound) return [];
    if (el.type === TYPE.tag) return [el.value, ...variables(el.children)];
    if (el.type === TYPE.plural || el.type === TYPE.select) {
      const inside = Object.values(el.options).flatMap((option) => option.value);
      // A number that is not written only chooses between “it” and “them”, which many languages do not.
      const isChoice = el.type === TYPE.plural && !JSON.stringify(inside).includes(pound);
      return [isChoice ? `${el.value}?` : el.value, ...variables(inside)];
    }
    return [el.value];
  });
const pound = `"type":${TYPE.pound}`;
/** What a text has to use, and what it may use. */
const shape = (folder: string, language: string) =>
  Object.fromEntries(
    flatten(
      JSON.parse(readFileSync(new URL(`${folder}/${language}.json`, root), 'utf8')) as Tree,
    ).map(([key, text]) => {
      const names = variables(parse(text));
      return [
        key,
        {
          must: new Set(names.filter((name) => !name.endsWith('?'))),
          may: new Set(names.map((name) => name.replace('?', ''))),
        },
      ];
    }),
  );

it.each(folders)('%s has the same messages and variables in every language', (folder) => {
  const reference = shape(folder, 'en');
  for (const language of languages) {
    const texts = shape(folder, language);
    expect(Object.keys(texts).sort(), language).toEqual(Object.keys(reference).sort());
    for (const [key, { must, may }] of Object.entries(reference)) {
      const used = texts[key]!.may;
      expect(
        [...must].filter((name) => !used.has(name)),
        `${language}, ${key}: missing`,
      ).toEqual([]);
      expect(
        [...used].filter((name) => !may.has(name)),
        `${language}, ${key}: unknown`,
      ).toEqual([]);
    }
  }
});

it('matches browser languages', () => {
  expect(matchLanguage(['zh-CN', 'en'])).toBe('zh-Hans');
  expect(matchLanguage(['zh'])).toBe('zh-Hans');
  expect(matchLanguage(['zh-TW', 'en'])).toBe('zh-Hant');
  expect(matchLanguage(['zh-Hant-HK'])).toBe('zh-Hant');
  expect(matchLanguage(['zh-Hans-HK'])).toBe('zh-Hans');
  expect(matchLanguage(['fr-CA'])).toBe('fr');
  expect(matchLanguage(['sv', 'en-GB'])).toBe('en');
  expect(matchLanguage([])).toBe('en');
});
