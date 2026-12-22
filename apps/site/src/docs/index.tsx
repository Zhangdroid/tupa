import { docHref, standIn } from '../address';
import type { Docs } from '../pages/Page';
import { Guide } from './Guide';
import { DOC_NAMES, type DocName, MOVED } from './names';
import { docOf } from './pages';

export const docs = (name: DocName): Docs => {
  standIn(name);
  return {
    tab: (lang) =>
      `${name === 'index' ? { en: 'Docs', zh: '文档' }[lang] : docOf(lang, name).name} · Tupa`,
    body: (lang) => <Guide name={name} lang={lang} />,
  };
};

/** The page at this address. A link to a part that moved goes on to where it is now. */
export const open = (at: string): Docs => {
  const name = DOC_NAMES.find((known) => known === at) ?? 'index';
  const page = docs(name);
  const part = location.hash.slice(1);
  if (name === 'index' && MOVED.includes(part))
    location.replace(`${docHref('trip-connector')}#${part}`);
  return page;
};
