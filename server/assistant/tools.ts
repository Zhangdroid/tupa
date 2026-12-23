import { Failure, type Platform, type Principal } from '../core/platform';
import { appCreationTools } from './declared';
import { toolsFor } from '../tools';
import { readChangeSet } from '../tools/change-sets';
import { memoryTools } from '../tools/memory';
import type { Tool } from './run';

/** Reading everything, and what each app lets an assistant propose. */
export const assistantTools = (platform: Platform, p: Principal): readonly Tool[] => [
  ...memoryTools(platform, p),
  ...appCreationTools(platform, p),
  ...toolsFor(platform, p),
];

const became = {
  proposed:
    'waiting for a decision. Nothing in it exists yet, so to change it, propose all of it again with replaces',
  applied: 'accepted and saved',
  dismissed: 'dismissed, nothing was saved',
  undone: 'saved, then undone',
  expired: 'expired without a decision',
};

/** What became of earlier proposals. A model only knows this when it is told. */
export async function changeSetLines(
  platform: Platform,
  p: Principal,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const lines = await Promise.all(
    // Only recent ones matter, and each is one query.
    ids.slice(-20).map(async (id): Promise<[string, string][]> => {
      try {
        const { status, title } = await readChangeSet(platform, p, id);
        return [[id, `${title} (id ${id}), ${became[status]}`]];
      } catch (error) {
        if (error instanceof Failure && error.status === 404) return [];
        throw error;
      }
    }),
  );
  return new Map(lines.flat());
}
