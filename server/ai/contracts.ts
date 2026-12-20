import { z } from 'zod';
import {
  chatInput,
  chatOutput,
  identifier,
  type ChatInput,
  type ChatOutput,
} from '@tupa/schemas/inference';
import type { AICredentials } from './providers';

export interface TaskContext {
  readonly model: string;
  readonly endpoint?: string;
  readonly credentials: AICredentials;
  readonly signal: AbortSignal;
  readonly fetch: typeof fetch;
}
export interface Task {
  readonly id: string;
  readonly schema: { input: unknown; output: unknown };
  parse(value: unknown): unknown;
  execute(input: unknown, context: TaskContext): Promise<unknown>;
}
export interface ModelAdapter {
  readonly version: 1;
  readonly id: string;
  readonly transport: 'http' | 'in-process';
  readonly tasks: readonly Task[];
}
export function defineTask<I extends z.ZodType, O extends z.ZodType>(
  id: string,
  input: I,
  output: O,
  handler: (input: z.output<I>, context: TaskContext) => Promise<z.input<O>>,
): Task {
  return {
    id: identifier.parse(id),
    schema: { input: z.toJSONSchema(input, { io: 'input' }), output: z.toJSONSchema(output) },
    parse(value) {
      return input.parse(value);
    },
    async execute(value, ctx) {
      return output.parse(await handler(value as z.output<I>, ctx));
    },
  };
}
export function chatTask(handler: (input: ChatInput, context: TaskContext) => Promise<ChatOutput>) {
  return defineTask('chat', chatInput, chatOutput, handler);
}
