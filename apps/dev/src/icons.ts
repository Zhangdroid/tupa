import type { IconName } from '@tupa/controls';

/** What stands in the opening of each part of the API. A new part gets the parcel until it has one. */
const PARTS: Record<string, IconName> = {
  records: 'notebook',
  sync: 'cloud',
  'zones-and-people': 'talk',
  files: 'photo',
  memory: 'idea',
  'people-places-and-links': 'pin',
  apps: 'suitcase',
  'changes-by-an-assistant': 'spark',
  'assistant-and-models': 'assistant',
  'sign-in': 'key',
  account: 'person',
  permissions: 'ticket',
  'everything-you-keep': 'parcel',
  'share-with-another-server': 'letter',
  'the-world-outside': 'weather',
  server: 'server',
};
export const iconOfPart = (slug: string) => PARTS[slug] ?? 'parcel';

/** The kinds of record, in the order in which they are shown. */
const KINDS = [
  ['notes', 'notebook', 'note document bookmark book highlight'],
  ['days', 'calendar', 'event task reminder'],
  ['trips', 'suitcase', 'trip booking visit participant'],
  ['media', 'photo', 'photo video audio file folder'],
  ['people', 'person', 'person contact organization'],
  ['places', 'pin', 'place location'],
  ['money', 'coin', 'expense purchase repayment repaymentReversal'],
  ['letters', 'letter', 'email conversation message'],
  ['fitness', 'kettlebell', 'workout exercise'],
  ['links', 'share', 'relation tag collection'],
] as const satisfies readonly (readonly [string, IconName, string])[];
export type KindName = (typeof KINDS)[number][0] | 'other';
export interface Kind {
  id: KindName;
  icon: IconName;
  types: string[];
}

/** Sorts types into kinds. What no kind names comes last, so a new type is never missing. */
export const kindsOf = (types: readonly string[]): Kind[] => {
  const left = new Set(types);
  const kinds: Kind[] = KINDS.map(([id, icon, names]) => ({
    id,
    icon,
    types: names
      .split(' ')
      .map((name) => `tupa.${name}`)
      .filter((type) => left.delete(type)),
  }));
  return [...kinds, { id: 'other' as const, icon: 'chip' as const, types: [...left] }].filter(
    ({ types }) => types.length,
  );
};

/** The groups of guides, in the order of the folders in `docs`. */
export const GUIDE_ICONS: Record<string, IconName> = {
  operate: 'server',
  data: 'photo',
  sync: 'cloud',
  access: 'key',
  memory: 'search',
  build: 'idea',
  testing: 'film',
};
