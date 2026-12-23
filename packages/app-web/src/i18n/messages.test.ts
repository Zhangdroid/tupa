import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vite-plus/test';
import { TYPE, parse, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { languages, matchLanguage } from '@tupa/account/languages';

const root = new URL('../../../../', import.meta.url);
const folders = [
  'packages/messages',
  'packages/messages/assistant',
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
    if (el.type === TYPE.plural || el.type === TYPE.select)
      return [el.value, ...Object.values(el.options).flatMap((option) => variables(option.value))];
    return [el.value];
  });
const shape = (folder: string, language: string) =>
  Object.fromEntries(
    flatten(
      JSON.parse(readFileSync(new URL(`${folder}/${language}.json`, root), 'utf8')) as Tree,
    ).map(([key, text]) => [
      key,
      [...new Set(variables(parse(text)))].sort((a, b) => (a < b ? -1 : 1)),
    ]),
  );

it.each(folders)('%s has the same messages and variables in every language', (folder) => {
  const reference = shape(folder, 'en');
  for (const language of languages) expect(shape(folder, language), language).toEqual(reference);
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
