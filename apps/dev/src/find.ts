import type { Api } from './api';
import type { Repository } from './repository';

export interface Entry {
  kind: 'request' | 'guide' | 'type' | 'tool' | 'feature';
  title: string;
  /** Searched as well, and shown under the title. */
  about?: string;
  href: string;
}

export const entriesOf = (api: Api, repository: Repository): Entry[] => [
  ...api.groups.flatMap((group) =>
    group.requests.map(({ slug, method, path, summary }) => ({
      kind: 'request' as const,
      title: summary,
      about: `${method} ${path}`,
      href: `/api/${group.slug}/${slug}`,
    })),
  ),
  ...repository.guides.flatMap(({ guides }) =>
    guides.map(({ slug, title }) => ({ kind: 'guide' as const, title, href: `/guides/${slug}` })),
  ),
  ...api.types.map(({ slug, type }) => ({
    kind: 'type' as const,
    title: type,
    href: `/types/${slug}`,
  })),
  ...api.tools.map(({ name, about }) => ({
    kind: 'tool' as const,
    title: name,
    about,
    href: `/tools#${name}`,
  })),
  ...Object.entries(repository.flows).map(([id, { name }]) => ({
    kind: 'feature' as const,
    title: name,
    href: `/features/${id}`,
  })),
];

/** Every word has to be somewhere. Those in the title, and at the start of a word, count most. */
export const find = (entries: Entry[], asked: string, most = 12) => {
  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const worth = ({ title, about = '' }: Entry) => {
    const [name, rest] = [title.toLowerCase(), about.toLowerCase()];
    let sum = 0;
    for (const word of words) {
      const at = name.indexOf(word);
      if (at === 0) sum += 4;
      else if (at > 0) sum += /[a-z0-9]/.test(name[at - 1]!) ? 2 : 3;
      else if (rest.includes(word)) sum += 1;
      else return 0;
    }
    // The shorter of two that match alike is closer to what was asked.
    return sum - name.length / 1000;
  };
  return entries
    .map((entry) => ({ entry, worth: worth(entry) }))
    .filter((one) => one.worth > 0)
    .toSorted((a, b) => b.worth - a.worth)
    .slice(0, most)
    .map(({ entry }) => entry);
};
