import type { ChangeSet } from '@tupa/schemas/change-sets';
import type { z } from 'zod';
import type { Platform, Principal } from '../core/platform';
import { complete, propose } from './change-sets';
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
        const plan = await tool.plan(owner, value);
        const changeSet = await propose(platform, p, set, plan);
        return { changeSet, ...set.review?.(plan, false) };
      };
      return [{ name, description, input, effect: tool.effect, run }];
    });
  });
}
