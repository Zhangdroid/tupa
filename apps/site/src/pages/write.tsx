import { renderToString } from 'react-dom/server';
import type { PageName } from '../address';
import { Page } from './Page';

/** The page as HTML, so that it can be read without JavaScript. */
export const write = (page: PageName) => renderToString(<Page page={page} first={() => 'en'} />);
