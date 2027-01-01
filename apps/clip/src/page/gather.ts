import { preparePicture } from '@tupa/app-web/photo';
import type { RecordStore } from '@tupa/app-web/records';
import { CloudError, type TupaClient } from '@tupa/sdk';
import { putPicture, putReason, putText, putWhole } from '../core/actions';
import { readPages, type Page, type Reason } from '../core/model';
import { articleOf, decode, type Article } from './article';
import { pictures } from './markdown';

type Client = Pick<TupaClient, 'page'>;

/** More than this is a gallery and no article. */
const most = 40;
/** Sharp on every screen at the width of the text. */
const widest = 1600;

const reasonOf: Record<string, Reason> = {
  page_private: 'private',
  page_missing: 'missing',
  page_closed: 'closed',
  page_too_large: 'large',
  page_wrong_type: 'type',
  world_source_missing: 'off',
};
const isHtml = (type: string) => !type || /html|xml/i.test(type);
const current = (store: RecordStore, id: string) =>
  readPages(store.getSnapshot().records).find((page) => page.id === id);
/** Someone may have thrown it away in the meantime, or the browser has handed over its text. */
const isWaiting = (store: RecordStore, { id }: Page) => current(store, id)?.state === 'waiting';

export const readHtml = (html: string, url: string): Article => {
  const document = new DOMParser().parseFromString(html, 'text/html');
  return articleOf(document, url);
};

/** Copies the pictures of a page, a few at a time. One that does not come leaves no trace. */
async function gatherPictures(store: RecordStore, client: Client, id: string, article: Article) {
  const page = current(store, id);
  if (!page) return;
  const own = [...(article.cover ? [article.cover] : []), ...pictures(article.blocks)];
  const wanted = [...new Set(own)].filter((from) => !page.pictures.has(from)).slice(0, most);
  const next = async () => {
    for (let from = wanted.shift(); from; from = wanted.shift())
      try {
        const { body, type } = await client.page(from, 'picture');
        const { file, cover } = await preparePicture(new Blob([body], { type }), widest);
        const page = current(store, id);
        if (!page) return;
        const { width, height } = cover;
        await putPicture(store, page, { file, from, width, height });
      } catch (error) {
        console.warn('A picture of a page did not come.', from, String(error));
      }
  };
  await Promise.all([next(), next(), next()]);
}

/** Brings the text of a page and then its pictures. False means: later again. */
export async function gather(store: RecordStore, client: Client, page: Page): Promise<boolean> {
  let article: Article;
  try {
    const { url, type, body } = await client.page(page.url);
    if (!isHtml(type)) {
      if (isWaiting(store, page)) await putReason(store, page, 'type');
      return true;
    }
    article = readHtml(decode(body, type), url);
  } catch (error) {
    const reason = error instanceof CloudError ? reasonOf[error.message] : undefined;
    if (!reason) return false;
    if (isWaiting(store, page)) await putReason(store, page, reason);
    return true;
  }
  if (!isWaiting(store, page)) return true;
  await putText(store, page, article);
  await gatherPictures(store, client, page.id, article);
  return true;
}

/**
 * A page that the browser handed over as someone sees it there. Answers whether it brought anything
 * new: a site often gives a server only the first lines of what its readers see.
 */
export async function takeHtml(
  store: RecordStore,
  client: Client | undefined,
  page: Page,
  html: string,
) {
  const article = readHtml(html, page.url);
  if (page.state !== 'kept') await putText(store, page, article);
  else if (article.letters > page.letters * 1.2 + 200) await putWhole(store, page, article);
  else return false;
  if (client) await gatherPictures(store, client, page.id, article);
  return true;
}
