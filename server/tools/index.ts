import type { ChangeSet } from '@tupa/schemas/change-sets';
import { uuid } from '@tupa/schemas';
import { z } from 'zod';
import { requireThat, type Platform, type Principal } from '../core/platform';
import { complete, decide, propose, readChangeSet } from './change-sets';
import type { AppToolSet } from './contracts';
import { tripTools } from './trip';

/** An app gives assistants its tools with one line here. */
export const appToolSets: readonly AppToolSet[] = [tripTools];

export interface AssistantTool {
  name: string;
  description: string;
  input: z.ZodObject;
  /** `propose` saves nothing. A person accepts the change set before anything is written. */
  effect: 'read' | 'propose' | 'complete';
  run(input: unknown): Promise<object>;
}

/**
 * Someone often wants something else in a proposal before they save it. The old one then goes away,
 * so that they never have two versions of the same thing to save.
 */
const replacement = z.object({
  replaces: uuid
    .optional()
    .describe(
      'ID of a proposal that is not saved yet, if this one takes its place. Give everything in it again, with the difference',
    ),
});

function mode(p: Principal, app: string): 'read' | 'write' | undefined {
  if (p.guest) return;
  if (p.scope === 'session') return 'write';
  if (p.scope === 'app') return p.app?.credential.apps?.find((entry) => entry.app === app)?.mode;
  // A personal token for one space must not reach the others.
  if ((p.scope === 'read' || p.scope === 'write') && p.zone === null) return p.scope;
  return;
}

export const writableApps = (p: Principal) =>
  appToolSets.filter(({ app }) => mode(p, app) === 'write');

/** What an assistant acting for this principal can use. The same list serves MCP and the apps. */
export function toolsFor(platform: Platform, p: Principal): AssistantTool[] {
  const owner = { db: platform.db, user: p.user, space: p.space };
  return appToolSets.flatMap((set) => {
    const allowed = mode(p, set.app);
    if (!allowed) return [];
    return set.tools.flatMap((tool): AssistantTool[] => {
      const { name, description, input } = tool;
      if (tool.effect === 'read')
        return [
          { name, description, input, effect: 'read', run: (value) => tool.run(owner, value) },
        ];
      if (allowed !== 'write') return [];
      const run = async (value: unknown): Promise<{ changeSet: ChangeSet }> => {
        if (tool.effect === 'complete') {
          const { id } = tool.input.parse(value);
          const { changeSet, writes, known } = await complete(platform, p, set, id, (plan) =>
            tool.complete(owner, plan, value),
          );
          return { changeSet, ...set.review?.({ writes, items: changeSet.items, known }, true) };
        }
        const { replaces, ...wanted } = value as { replaces?: unknown };
        const old = replacement.parse({ replaces }).replaces;
        const before = old ? await readChangeSet(platform, p, old) : undefined;
        requireThat(!before || before.app === set.app, 403, 'app_forbidden');
        // What is saved already needs a change of its own.
        requireThat(before?.status !== 'applied', 409, 'change_set_applied');
        const plan = await tool.plan(owner, wanted);
        const changeSet = await propose(platform, p, set, plan);
        if (before?.status === 'proposed')
          await decide(platform, p, appToolSets, before.id, 'dismiss');
        return { changeSet, ...set.review?.(plan, false) };
      };
      const accepted = tool.effect === 'propose' ? input.extend(replacement.shape) : input;
      return [{ name, description, input: accepted, effect: tool.effect, run }];
    });
  });
}
