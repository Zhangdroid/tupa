/** What a note said at one moment. */
export interface Version {
  id: number;
  time: number;
  title: string;
  content: string;
}
const minute = 60_000;

/**
 * Every pause in the writing is kept, which is far more than anyone wants to read. Of the time that someone wrote
 * without leaving the note for long, the last one of each hour is enough. The newest comes first.
 */
export function versionsOf(all: readonly Version[]) {
  const versions: Version[] = [];
  let before = Infinity;
  for (const one of all) {
    const after = versions.at(-1);
    const isPause = before - one.time > 5 * minute;
    before = one.time;
    if (after && after.content === one.content && after.title === one.title) continue;
    if (!after || isPause || after.time - one.time >= 60 * minute) versions.push(one);
  }
  return versions.filter(({ content, title }) => content || title);
}
