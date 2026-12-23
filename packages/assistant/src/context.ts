import type { AssistantContext, AssistantState } from '@tupa/schemas/assistant';
import type { UnderstandingState } from '@tupa/schemas/understanding';
import type { ChangeSet } from '@tupa/schemas/change-sets';
import type { TupaClient } from '@tupa/sdk';
import { createContext, use } from 'react';
import type { Conversation } from './conversation';
import type { AssistantMessages } from './messages';

/** Someone who chose a model never gets the one of the server without knowing. */
export const canAnswer = ({ settings, server }: AssistantState) =>
  settings ? settings.hasKey || settings.provider === 'own' : Boolean(server?.agreedAt);
/** The model of the server waits for a yes. */
export const offerOf = (state: AssistantState | undefined) =>
  (state && !state.settings && state.offer) || undefined;

export type OpenRecord = NonNullable<AssistantContext['open']>;

export interface Assistant {
  client: TupaClient;
  text: AssistantMessages;
  language: string;
  app: string | undefined;
  conversation: Conversation;
  /** `undefined` until the server has answered. */
  state: AssistantState | undefined;
  /**
   * It can answer, or it can once the person agrees to who receives what they ask. Remembered from
   * the last visit until the server has answered.
   */
  isReady: boolean;
  setState: (state: AssistantState) => void;
  /** Who reads a line that fills a form. `null` when nobody can, `undefined` until it is known. */
  reader: UnderstandingState['reader'] | undefined;
  openRecord: { current: OpenRecord | undefined };
  onSaved: (set: ChangeSet) => void;
  /** Opens the assistant. With a question it asks at once. */
  open: (question?: string) => void;
}
/** `null` while signed out. */
export const Context = createContext<Assistant | null>(null);

export const useAssistantContext = () => {
  const value = use(Context);
  if (!value) throw Error('Put AssistantProvider around the app.');
  return value;
};
