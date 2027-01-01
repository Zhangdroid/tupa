import type { DocName } from './docs/names';

export type PageName = 'apps' | 'install' | 'docs' | 'support' | 'privacy' | 'terms' | 'i' | '404';

/** The preview is a folder of files at any address. On tupa.one the pages have no ending. */
const loose = import.meta.env.MODE === 'preview';
/** From a page of the docs, which is one folder further in, back to the others. */
let up = './';
export const standIn = (doc: DocName | undefined) => {
  up = doc && doc !== 'index' ? '../' : './';
};

export const pageHref = (page: PageName) => (loose ? `${up}${page}.html` : `/${page}`);
export const docHref = (doc: DocName) => {
  if (doc === 'index') return pageHref('docs');
  return loose ? `${up}docs/${doc}.html` : `/docs/${doc}`;
};
export const homeHref = (part = '') => `${loose ? `${up}index.html` : '/'}${part && `#${part}`}`;
export const logoHref = () => (loose ? `${up}tupa.svg` : '/tupa.svg');

/** The icon of an app in this repository. The build copies them, see src/apps/plugin.ts. */
export const iconHref = (app: string) => `./icons/${app}.svg`;
/** What one sees through the arch of its icon. */
export const viewHref = (app: string) => `./views/${app}.svg`;

export const MAIL = 'support@tupa.one';
export const CONNECTOR = 'https://mcp.tupa.one/mcp';
/** Trip in the App Store. */
export const TRIP = 'https://apps.apple.com/app/id6849414581';
/** Every app with examples, without an account. */
export const DEMO = 'https://demo.tupa.one';
/** The site for developers, made from `services/dev`. */
export const DEV = 'https://dev.tupa.one';
export const SOURCE = 'https://github.com/Zhangdroid/tupa';
