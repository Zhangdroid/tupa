import type { ChangeSet } from '@tupa/schemas/change-sets';
import { Failure, type Platform, type Principal } from '../core/platform';
import { appCreationTools } from './declared';
import { appToolSets, toolsFor } from '../tools';
import { decide, readChangeSet } from '../tools/change-sets';
import { memoryTools } from '../tools/memory';
import type { Tool } from './run';

const headers = new Set(appToolSets.map(({ header }) => header));
/** The name of the new trip, or of another new space, in a set. */
const makes = ({ items }: ChangeSet) =>
  items.find(({ action, type }) => action === 'create' && headers.has(type))?.title;

/**
 * Reading everything, and what each app lets an assistant propose. `waiting` holds what it proposed
 * earlier in the conversation. A model can forget to say that a new version of a trip replaces the
 * one before, and the person would then save the same trip twice.
 */
export function assistantTools(
  platform: Platform,
  p: Principal,
  waiting: readonly string[] = [],
): readonly Tool[] {
  const earlier = [...waiting];
  const proposing = toolsFor(platform, p).map((tool): Tool => {
    if (tool.effect !== 'propose') return tool;
    return {
      ...tool,
      async run(input: never) {
        const result = (await tool.run(input)) as { changeSet: ChangeSet };
        const name = makes(result.changeSet);
        for (const id of name ? earlier : []) {
          const old = await readChangeSet(platform, p, id).catch(() => undefined);
          if (old?.status === 'proposed' && makes(old) === name)
            await decide(platform, p, appToolSets, id, 'dismiss');
        }
        earlier.push(result.changeSet.id);
        return result;
      },
    };
  });
  return [...memoryTools(platform, p), ...appCreationTools(platform, p), ...proposing];
}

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
