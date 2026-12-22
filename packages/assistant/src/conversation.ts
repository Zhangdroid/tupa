import {
  addAssistantEvent,
  type AssistantContext,
  type AssistantFailure,
  type AssistantPart,
} from '@tupa/schemas/assistant';
import { CloudError, type TupaClient } from '@tupa/sdk';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  state: 'running' | 'done' | 'stopped' | 'failed';
  parts: readonly AssistantPart[];
  failure?: AssistantFailure | undefined;
}
/** Why a question was not even accepted. */
export type Refusal = 'off' | 'offline' | 'busy' | 'full' | 'limited' | 'failed';

export interface ConversationState {
  id?: string | undefined;
  messages: readonly Message[];
  loading: boolean;
  refusal?: Refusal | undefined;
}

const empty: ConversationState = { messages: [], loading: false };
const reason = (error: unknown): Refusal => {
  if (!(error instanceof CloudError)) return error instanceof TypeError ? 'offline' : 'failed';
  if (error.message === 'assistant_off') return 'off';
  if (error.message === 'conversation_busy') return 'busy';
  if (error.message === 'conversation_full') return 'full';
  return error.status === 429 ? 'limited' : 'failed';
};

type Client = Pick<TupaClient, 'assistant'>;

/**
 * The conversation that is open. It lives outside the screens, so an answer goes on while its sheet
 * is closed. `remember` keeps its id for the next Tupa app in the same tab.
 */
export class Conversation {
  state: ConversationState = empty;
  private readonly listeners = new Set<() => void>();
  private stopping: AbortController | undefined;
  /** Counts what was opened, so a late reply cannot replace something newer. */
  private turn = 0;

  constructor(
    private readonly client: Client,
    private readonly remember: (id: string | undefined) => void = () => {},
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(change: Partial<ConversationState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  get running() {
    return this.state.messages.at(-1)?.state === 'running';
  }

  /** Ends the running answer. The server keeps what it has so far. */
  stop() {
    this.stopping?.abort();
  }

  reset() {
    this.stop();
    this.turn++;
    this.remember(undefined);
    this.set({ ...empty, id: undefined, refusal: undefined });
  }

  clearRefusal() {
    this.set({ refusal: undefined });
  }

  async open(id: string) {
    this.reset();
    const turn = this.turn;
    this.set({ id, loading: true });
    try {
      const { messages } = await this.client.assistant.conversation(id);
      if (turn !== this.turn) return;
      this.remember(id);
      this.set({ messages, loading: false });
    } catch (error) {
      if (turn !== this.turn) return;
      // Deleted in the meantime, or it belongs to someone who used this tab before.
      if (error instanceof CloudError && error.status === 404) this.reset();
      else this.set({ id: undefined, loading: false, refusal: reason(error) });
    }
  }

  /** Resolves to false when the question was not accepted. It is then not part of the conversation. */
  async ask(text: string, context: AssistantContext): Promise<boolean> {
    if (this.running || this.state.loading) return false;
    const { messages: before, id } = this.state;
    const { turn } = this;
    const stopping = (this.stopping = new AbortController());
    let answer: Message = { id: 'answer', role: 'assistant', state: 'running', parts: [] };
    const question: Message = {
      id: 'question',
      role: 'user',
      state: 'done',
      parts: [{ type: 'text', text }],
    };
    let accepted = false;
    const show = (change: Partial<Message> = {}) => {
      answer = { ...answer, ...change };
      if (turn === this.turn) this.set({ messages: [...before, question, answer] });
    };
    this.set({ refusal: undefined });
    show();
    try {
      for await (const event of this.client.assistant.ask(
        { text, context, ...(id ? { conversationId: id } : {}) },
        stopping.signal,
      )) {
        if (event.type === 'start') {
          accepted = true;
          question.id = event.questionId;
          if (turn === this.turn) {
            this.remember(event.conversationId);
            this.set({ id: event.conversationId });
          }
          show({ id: event.answerId });
        } else if (event.type === 'end') show({ state: event.state, failure: event.failure });
        else show({ parts: addAssistantEvent(answer.parts, event) });
      }
      // The connection closed before the end.
      if (answer.state === 'running') show({ state: 'failed', failure: 'failed' });
    } catch (error) {
      if (stopping.signal.aborted) {
        show({ state: 'stopped' });
        return true;
      }
      if (accepted) show({ state: 'failed', failure: 'failed' });
      else if (turn === this.turn) this.set({ messages: before, refusal: reason(error) });
    }
    return accepted;
  }
}
