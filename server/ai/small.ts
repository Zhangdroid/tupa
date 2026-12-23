/**
 * A model that comes with the host. It reads the line that fills a form, and answers people who have
 * not chosen a model of their own.
 */
export interface SmallModel {
  model: string;
  /** Who runs it, as a person would look it up. */
  host: string;
  /** The name of that company, and where it says how it treats what it receives. */
  company: string;
  terms: string;
  /** Answers with an object that follows the schema, or throws. */
  read(question: SmallQuestion, signal: AbortSignal): Promise<unknown>;
  /**
   * Continues a conversation with tools. Takes the body of a chat completions request without its
   * model, and gives the stream such a request would have. Throws `DailyLimit` when the day is used.
   */
  converse(
    request: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;
  /** When the allowance of the day starts again. */
  renews(): Date;
}
/** Nothing more is free today. */
export class DailyLimit extends Error {
  constructor() {
    super('daily_limit');
  }
}
export interface SmallQuestion {
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  schema: Record<string, unknown>;
  maxTokens: number;
}
