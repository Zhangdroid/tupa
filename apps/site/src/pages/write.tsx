import { renderToString } from 'react-dom/server';
import { type PageName, standIn } from '../address';
import { App } from '../App';
import { docs } from '../docs';
import { DOC_NAMES, type DocName } from '../docs/names';
import { docOf } from '../docs/pages';
import { Page } from './Page';

/** The page as HTML, so that it can be read without JavaScript. */
export const write = (page: PageName | 'index') => {
  standIn(undefined);
  const first = () => 'en' as const;
  return renderToString(
    page === 'index' ? <App first={first} /> : <Page page={page} first={first} />,
  );
};

/** The same for each page of the docs, with what a search engine shows of it. */
export const writeDocs = (named: (html: string) => string) =>
  DOC_NAMES.map((name: DocName) => {
    const doc = docs(name);
    return {
      name,
      tab: doc.tab('en'),
      about: docOf('en', name).lead.replaceAll('*', ''),
      html: named(renderToString(<Page page="docs" docs={doc} first={() => 'en'} />)),
    };
  });
