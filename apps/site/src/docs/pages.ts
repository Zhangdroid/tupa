import type { Lang } from '../content';
import type { Doc } from './markdown';
import type { DocName } from './names';

const files = import.meta.glob<Doc>('./{en,zh}/*.md', { eager: true, import: 'default' });

export const docOf = (lang: Lang, name: DocName): Doc => {
  const doc = files[`./${lang}/${name}.md`];
  if (!doc) throw Error(`The docs have no ${lang}/${name}.md.`);
  return doc;
};
