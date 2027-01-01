import type { RecordStore, Write } from '@tupa/app-web/records';
import { longestTitle, payloadOf } from './actions';
import { noteType, readNotes } from './model';
import { addressOf, type Ref } from './refs';

/** A note as another app wrote it. */
export interface Brought {
  title: string;
  content: string;
  tags: string[];
}

const front = /^---\r?\n([^]*?)\r?\n---\r?\n/;
const unquote = (words: string) => words.trim().replace(/^(["'])(.*)\1$/, '$2');

/** Reads a file of Bear, Obsidian, Notion, Apple Notes or any editor. */
export function readBrought(name: string, text: string): Brought {
  let content = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let title = '';
  let tags: string[] = [];
  const head = front.exec(content)?.[1];
  // Two lines across a page may also only be lines.
  if (head && /^\w[\w -]*:/m.test(head)) {
    content = content.slice(front.exec(content)![0].length);
    title = unquote(/^title:(.*)$/m.exec(head)?.[1] ?? '');
    const list = /^tags:[ \t]*(.*(?:\n[ \t]*- .*)*)$/m.exec(head)?.[1] ?? '';
    tags = list
      .replace(/^\[|\]$/g, '')
      .split(/,|\n[ \t]*- /)
      .map(unquote)
      .filter(Boolean);
  }
  content = content.trim();
  const heading = /^# +(.+?)(?: +#+)?(?:\n+|$)/.exec(content);
  if (heading && (!title || heading[1] === title)) {
    title = heading[1]!;
    content = content.slice(heading[0].length);
  }
  // Notion puts a long number behind every name.
  title ||= name.replace(/\.[^.]+$/, '').replace(/ [0-9a-f]{32}$/, '');
  return { title: title.trim().slice(0, longestTitle), content: content.trim(), tags };
}

const baseOf = (path: string) => {
  const name = path.split(/[?#]/)[0]!.split('/').at(-1)!;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};
/** Both ways in which notes point to a file beside them. */
const picture =
  /!\[[^\]\n]*\]\(\s*<?([^)>\n]+?)>?(?:\s+"[^"\n]*")?\s*\)|!\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/g;

/** The names of the pictures that a text shows. */
export const picturesIn = (content: string) =>
  [...content.matchAll(picture)].map(([, path, wiki]) => baseOf(path ?? wiki!));

/** Each picture becomes a card of its own, so it goes on a line of its own. */
export const withPhotos = (content: string, photos: ReadonlyMap<string, Ref>) =>
  content
    .replace(picture, (all, path?: string, wiki?: string) => {
      const ref = photos.get(baseOf(path ?? wiki!));
      return ref ? `\n\n[…](${addressOf(ref)})\n\n` : all;
    })
    .replace(/[ \t]*\n\s*\n(\[…\]\(tupa:[^)]*\))\n\s*\n[ \t]*/g, '\n\n$1\n\n')
    .trim();

export interface Result {
  ids: string[];
  /** Those that are here already, word for word. */
  known: number;
  failed: number;
}

/** Every write shows on all screens, so a thousand notes come in a few of them. */
const atOnce = 50;

/** Makes a note of every text and a photo of every picture in one of them. */
export async function bringNotes(
  store: RecordStore,
  files: readonly File[],
  addPicture: (file: File) => Promise<Ref>,
  /** Hears how many files are through. */
  onStep?: (done: number, all: number) => void,
): Promise<Result> {
  const texts = files.filter(({ name }) => /\.(md|markdown|txt)$/i.test(name));
  const pictures = new Map(files.map((file) => [file.name, file]));
  const added = new Map<string, Ref>();
  const keyOf = (title: string, content: string) => `${title}\n${content}`;
  const here = new Set(
    readNotes(store.getSnapshot().records).map(({ title, content }) => keyOf(title, content)),
  );
  const result: Result = { ids: [], known: 0, failed: 0 };
  const zoneId = store.getSnapshot().home!;
  const failed = (error: unknown) => {
    console.error(error);
    result.failed++;
  };
  const waiting: (Extract<Write, { kind: 'create' }> & {
    payload: { title: string; content: string };
  })[] = [];
  const keep = async () => {
    const some = waiting.splice(0);
    if (!some.length) return;
    try {
      result.ids.push(...(await store.write(zoneId, some)));
    } catch (error) {
      failed(error);
      // One was refused. Those before it are kept, and those after it get their turn.
      const kept = new Map(
        readNotes(store.getSnapshot().records).map((note) => [
          keyOf(note.title, note.content),
          note.id,
        ]),
      );
      const ids = some.map(({ payload: { title, content } }) => kept.get(keyOf(title, content)));
      const refused = ids.indexOf(undefined);
      result.ids.push(...ids.slice(0, refused).map((id) => id!));
      waiting.push(...some.slice(refused + 1));
      await keep();
    }
  };
  for (const file of texts)
    try {
      const { title, content, tags } = readBrought(file.name, await file.text());
      for (const name of picturesIn(content)) {
        const image = pictures.get(name);
        if (image && !added.has(name)) added.set(name, await addPicture(image));
      }
      const words = withPhotos(content, added);
      const key = keyOf(title, words);
      if (here.has(key)) {
        result.known++;
        continue;
      }
      here.add(key);
      const payload = payloadOf(
        { title, content: words },
        new Date(file.lastModified || Date.now()),
      );
      waiting.push({
        kind: 'create',
        type: noteType,
        payload: { ...payload, ...(tags.length ? { tags } : {}) },
      });
      if (waiting.length < atOnce) continue;
      await keep();
      onStep?.(result.ids.length + result.known + result.failed, texts.length);
    } catch (error) {
      failed(error);
    }
  await keep();
  return result;
}
