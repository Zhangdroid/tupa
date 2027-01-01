import type * as Unpdf from 'unpdf';

/*
 * The reader for PDFs is most of the code of the server, and hardly any visitor adds one. A service
 * worker can't import code later, so this fetches it as text the first time a PDF has to be read.
 */

type Reader = typeof Unpdf;
let reader: Promise<Reader> | undefined;
const load = async () => {
  const file = await fetch(`/demo/assets/pdf-${import.meta.env.VITE_TUPA_DEMO}.js`);
  if (!file.ok) throw Error(`The reader for PDFs answers ${file.status}.`);
  // It is a file of this site and defines one name.
  return Function(`${await file.text()};return tupaPdf`)() as Reader;
};
export const getDocumentProxy: Reader['getDocumentProxy'] = async (...given) => {
  reader ??= load();
  reader.catch(() => (reader = undefined));
  return (await reader).getDocumentProxy(...given);
};
