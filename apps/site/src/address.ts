export type PageName = 'docs' | 'support' | 'privacy' | 'terms' | 'i' | '404';

/** The preview is a folder of files at any address. On tupa.one the pages have no ending. */
const loose = import.meta.env.MODE === 'preview';

export const pageHref = (page: PageName) => (loose ? `./${page}.html` : `/${page}`);
export const homeHref = (part = '') => `${loose ? './index.html' : '/'}${part && `#${part}`}`;
export const LOGO = loose ? './tupa.svg' : '/tupa.svg';

export const MAIL = 'support@tupa.one';
export const CONNECTOR = 'https://mcp.tupa.one/mcp';

/** Trip in the App Store. */
export const TRIP = 'https://apps.apple.com/app/id6849414581';
