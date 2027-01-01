// It lies in the app that came first, because its iPhone app packs the same file.
import formats from '../../../../apple/app/Sources/TupaUploads/formats.json';

/**
 * What a file can be. The iPhone app reads the same list of formats. A document is a `tupa.file` and
 * not a `tupa.document`, because assistants that may read notes may read those too, and nobody
 * agreed to that for what they upload. The last one is no built-in type, so that a server of any
 * version takes it.
 */
export const fileTypes = [
  'tupa.photo',
  'tupa.video',
  'tupa.audio',
  'tupa.file',
  'app.home.other',
] as const;
export type FileType = (typeof fileTypes)[number];

const kinds = Object.entries(formats) as [keyof typeof formats, Record<string, string>][];
const endings = new Map(kinds.flatMap(([, own]) => Object.entries(own)));
const types = new Map(
  kinds.flatMap(([kind, own]) =>
    Object.values(own).map((mime): [string, FileType] => [
      mime,
      kind === 'other' ? 'app.home.other' : `tupa.${kind}`,
    ]),
  ),
);

export const formatOfName = (name: string) => endings.get(name.split('.').at(-1)!.toLowerCase());

/** The kind of a format. Nobody is asked for it, and what is unknown is taken like any other. */
export function typeOfFormat(mime = ''): FileType {
  const known = types.get(mime);
  if (known) return known;
  // Such as the working file of a drawing program, which no viewer of photos shows.
  if (/^image\/vnd\./.test(mime)) return 'app.home.other';
  const [family] = mime.split('/');
  if (family === 'image') return 'tupa.photo';
  if (family === 'video' || family === 'audio') return `tupa.${family}`;
  return family === 'text' ? 'tupa.file' : 'app.home.other';
}
