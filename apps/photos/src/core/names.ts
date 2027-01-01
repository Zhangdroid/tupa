import type { Photo } from './model';

const endings: Record<string, string> = { jpeg: 'jpg', quicktime: 'mov' };

/** What each file is called: its caption or its day. Two of a name get a number, so none is lost. */
export function fileNames(files: readonly { photo: Photo; type: string }[]): string[] {
  const taken = new Set<string>();
  return files.map(({ photo, type }) => {
    const kind = type.split('/').at(-1) ?? '';
    const ending = kind && `.${endings[kind] ?? kind}`;
    const name = photo.caption.replace(/[\\/:*?"<>|]+/g, ' ').trim() || photo.day;
    let next = `${name}${ending}`;
    for (let at = 2; taken.has(next.toLowerCase()); at++) next = `${name} ${at}${ending}`;
    taken.add(next.toLowerCase());
    return next;
  });
}
