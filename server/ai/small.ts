/** A model that comes with the host. It only ever reads the line that fills a form. */
export interface SmallModel {
  model: string;
  /** Who runs it, as a person would look it up. */
  host: string;
  /** Answers with an object that follows the schema, or throws. */
  read(question: SmallQuestion, signal: AbortSignal): Promise<unknown>;
}
export interface SmallQuestion {
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  schema: Record<string, unknown>;
  maxTokens: number;
}
