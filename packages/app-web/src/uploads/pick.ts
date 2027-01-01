export interface Picked {
  name: string;
  file: File;
  /** The one it lay in, when a whole folder was dropped. Search finds it by this name. */
  folder?: string;
}

/** Asks for any number of files. Has to run in a click. */
export function pickFiles(
  onPick: (files: Picked[]) => void,
  // Without HEIC in this list an iPhone turns its photos into JPEG before it hands them over.
  accept = 'image/heic,image/heif,*/*',
) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = accept;
  input.onchange = () => {
    const files = [...(input.files ?? [])].map((file) => ({ name: file.name, file }));
    if (files.length) onPick(files);
  };
  input.click();
}

const readAll = async (folder: FileSystemDirectoryReader) => {
  const entries: FileSystemEntry[] = [];
  // It answers in pages of a hundred and ends with an empty one.
  for (;;) {
    const page = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      folder.readEntries(resolve, reject),
    );
    if (!page.length) return entries;
    entries.push(...page);
  }
};

async function filesIn(entry: FileSystemEntry, folder?: string): Promise<Picked[]> {
  // Such as .DS_Store, which nobody means to keep.
  if (entry.name.startsWith('.')) return [];
  if (entry.isDirectory) {
    const entries = await readAll((entry as FileSystemDirectoryEntry).createReader());
    return (await Promise.all(entries.map((inner) => filesIn(inner, entry.name)))).flat();
  }
  const file = await new Promise<File>((resolve, reject) =>
    (entry as FileSystemFileEntry).file(resolve, reject),
  );
  return [{ name: file.name, file, ...(folder ? { folder } : {}) }];
}

/** Everything that was dropped, also from inside folders. */
export async function droppedFiles({ items }: DataTransfer): Promise<Picked[]> {
  // The list is empty after the first wait, so every entry is taken before it.
  const entries = [...items].flatMap((item) => item.webkitGetAsEntry() ?? []);
  return (await Promise.all(entries.map((entry) => filesIn(entry).catch(() => [])))).flat();
}
