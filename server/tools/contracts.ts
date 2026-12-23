import type { Payload } from '@tupa/schemas';
import type { ChangeItem } from '@tupa/schemas/change-sets';
import type { z } from 'zod';
import type { DB } from '../core/platform';

/** Whose data a tool works with. It covers every space of this person, never those shared by others. */
export interface Owner {
  db: DB;
  user: string;
  space: string;
}

export type Write =
  | { kind: 'create'; id: string; type: string; payload: Payload; declaration?: string }
  // `base` is the operation that last changed the record when the edit was planned.
  | {
      kind: 'update';
      id: string;
      base: string;
      patch: Payload;
      unset: string[];
      declaration?: string;
    }
  | { kind: 'remove'; id: string; base: string };

export interface Plan {
  title: string;
  /** Without a zone, applying the plan makes a new one. */
  zoneId?: string;
  /** Every effect, in words a person understands. */
  items: ChangeItem[];
  writes: Write[];
  /** What the app knows already and `review` compares with. It is not stored. */
  known?: unknown;
}

interface Definition {
  name: string;
  /** Written for a model: when to call it, and what the values mean. */
  description: string;
  input: z.ZodObject;
}
export interface ReadTool extends Definition {
  effect: 'read';
  run(owner: Owner, input: unknown): Promise<object>;
}
export interface ProposeTool extends Definition {
  effect: 'propose';
  /** Decide what to write. The shared code stores, applies and undoes it. */
  plan(owner: Owner, input: unknown): Promise<Plan>;
}

/**
 * Adds facts to a proposal that nobody has decided about yet. The person may have read its items
 * already, so it fills what was reported as missing or wrong and leaves everything else alone.
 */
export type Proposed = Pick<Plan, 'writes' | 'items'> & { zoneId: string };
export interface CompleteTool extends Definition {
  effect: 'complete';
  input: z.ZodObject<{ id: z.ZodType<string> }>;
  complete(owner: Owner, plan: Proposed, input: unknown): Promise<Pick<Plan, 'writes' | 'known'>>;
}

export interface AppToolSet {
  /** The name in a permission, such as `trip`. Never change it. */
  app: string;
  /** The first record of each space of this app. */
  header: string | null;
  /** Starts the name of a new space. */
  label: string;
  /** The only record types these tools may write. */
  types: readonly string[];
  tools: readonly (ReadTool | ProposeTool | CompleteTool)[];
  /** What an assistant should still add. It comes with the proposal, and never holds it up. */
  review?(plan: Pick<Plan, 'writes' | 'items' | 'known'>, again: boolean): object;
}

export function readTool<Input extends z.ZodObject>(tool: {
  name: string;
  description: string;
  input: Input;
  run(owner: Owner, input: z.output<Input>): Promise<object>;
}): ReadTool {
  return {
    ...tool,
    effect: 'read',
    run: (owner, input) => tool.run(owner, tool.input.parse(input)),
  };
}
export function proposeTool<Input extends z.ZodObject>(tool: {
  name: string;
  description: string;
  input: Input;
  plan(owner: Owner, input: z.output<Input>): Promise<Plan>;
}): ProposeTool {
  return {
    ...tool,
    effect: 'propose',
    plan: (owner, input) => tool.plan(owner, tool.input.parse(input)),
  };
}
export function completeTool<Input extends z.ZodObject<{ id: z.ZodType<string> }>>(tool: {
  name: string;
  description: string;
  input: Input;
  complete(
    owner: Owner,
    plan: Proposed,
    input: z.output<Input>,
  ): Promise<Pick<Plan, 'writes' | 'known'>>;
}): CompleteTool {
  return {
    ...tool,
    effect: 'complete',
    complete: (owner, plan, input) => tool.complete(owner, plan, tool.input.parse(input)),
  };
}
