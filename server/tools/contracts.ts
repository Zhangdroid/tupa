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

export interface AppToolSet {
  /** The name in a permission, such as `trip`. Never change it. */
  app: string;
  /** The first record of each space of this app. */
  header: string | null;
  /** Starts the name of a new space. */
  label: string;
  /** The only record types these tools may write. */
  types: readonly string[];
  tools: readonly (ReadTool | ProposeTool)[];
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
