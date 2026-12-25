import { matchLanguage } from '@tupa/account/languages';
import { useAccount } from '@tupa/account/react';
import type { AssistantState } from '@tupa/schemas/assistant';
import type { ChangeSet } from '@tupa/schemas/change-sets';
import type { UnderstandingState, UnderstandInput } from '@tupa/schemas/understanding';
import type { TupaClient } from '@tupa/sdk';
import { type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chat } from './chat';
import { type Assistant, canAnswer, Context, offerOf, type OpenRecord } from './context';
import { Conversation } from './conversation';
import { Face } from './face';
import { type AssistantMessages, loadAssistantMessages } from './messages';

export interface AssistantProviderProps {
  /** The path of the app, such as `trip`. */
  app?: string;
  /** Runs after a suggestion was saved or undone, so the app can fetch the changes. */
  onSaved?: (set: ChangeSet) => void;
  children: ReactNode;
}

const remembered = 'tupa.assistant';
/** Who has set it up on this browser, so the button stands there from the first moment. */
const setUpBy = 'tupa.assistant.user';
const isSetUpBy = (user: string) => {
  try {
    return localStorage.getItem(setUpBy) === user;
  } catch {
    return false;
  }
};

/** Whoever turned the model of the server off sees no button, like anyone without a model. */
const isThere = (state: AssistantState) => canAnswer(state) || offerOf(state)?.refused === false;

/** Put it inside `AccountProvider`, around the app. It holds the one assistant sheet. */
export const AssistantProvider = ({ children, ...props }: AssistantProviderProps) => {
  const { state, account } = useAccount();
  // The demo has no server that could answer.
  const user = state.status === 'signed-in' ? state.user.id : undefined;
  const [assistant, setAssistant] = useState<Assistant | null>(null);
  return (
    <Context value={user ? assistant : null}>
      {children}
      {/* Another person starts with nothing of the one before. */}
      {user && account && (
        <Session key={user} user={user} client={account.client} publish={setAssistant} {...props} />
      )}
    </Context>
  );
};

/** Stands next to the app instead of around it, so signing in never rebuilds the page. */
function Session({
  user,
  client,
  app,
  onSaved,
  publish,
}: Omit<AssistantProviderProps, 'children'> & {
  user: string;
  client: TupaClient;
  publish: (assistant: Assistant | null) => void;
}) {
  const { language } = useAccount();
  const [text, setText] = useState<AssistantMessages>();
  useEffect(() => {
    let current = true;
    void loadAssistantMessages(matchLanguage([language])).then((next) => current && setText(next));
    return () => {
      current = false;
    };
  }, [language]);
  const [isOpen, setOpen] = useState(false);
  const [state, setState] = useState<AssistantState>();
  const [known, setKnown] = useState(() => isSetUpBy(user));
  const isReady = state ? isThere(state) : known;
  useEffect(() => {
    client.assistant.state().then(setState, () => {});
  }, [client]);
  useEffect(() => {
    if (!state) return;
    setKnown(isThere(state));
    try {
      if (isThere(state)) localStorage.setItem(setUpBy, user);
      else localStorage.removeItem(setUpBy);
    } catch {
      // Without storage the button appears once the server has answered.
    }
  }, [state, user]);
  const [reader, setReader] = useState<UnderstandingState['reader']>();
  const chosen = state?.settings;
  const agreedAt = state?.server?.agreedAt;
  useEffect(() => {
    if (chosen === undefined) return;
    let current = true;
    client.assistant.understanding().then(
      (next) => current && setReader(next.reader),
      // An older server cannot read lines.
      () => current && setReader(null),
    );
    return () => {
      current = false;
    };
  }, [client, chosen, agreedAt]);
  const openRecord = useRef<OpenRecord | undefined>(undefined);
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const [conversation] = useState(
    () =>
      new Conversation(client, (id) => {
        try {
          if (id) sessionStorage.setItem(remembered, id);
          else sessionStorage.removeItem(remembered);
        } catch {
          // Without storage the next app starts a new conversation.
        }
      }),
  );
  const [question, setQuestion] = useState<string>();

  const open = useCallback((next?: string) => {
    setQuestion(next);
    setOpen(true);
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (!isOpen) return;
    // Read again each time, because another app or device may have changed it.
    client.assistant.state().then(setState, () => {});
    if (started.current) return;
    started.current = true;
    let id;
    try {
      id = sessionStorage.getItem(remembered);
    } catch {
      // The same as nothing remembered.
    }
    if (id) void conversation.open(id);
  }, [client, conversation, isOpen]);
  useEffect(() => () => conversation.stop(), [conversation]);

  const assistant = useMemo<Assistant | undefined>(
    () =>
      text && {
        client,
        text,
        language,
        app,
        conversation,
        state,
        isReady,
        setState,
        reader,
        openRecord,
        onSaved: (set) => saved.current?.(set),
        open,
      },
    [app, client, conversation, isReady, language, open, reader, state, text],
  );
  useEffect(() => assistant && publish(assistant), [assistant, publish]);
  useEffect(() => () => publish(null), [publish]);

  if (!assistant) return null;
  return (
    <Context value={assistant}>
      <Chat
        isOpen={isOpen}
        onOpenChange={setOpen}
        question={question}
        onAsked={() => setQuestion(undefined)}
      />
    </Context>
  );
}

/** For an app that opens the assistant from a place of its own. `null` while signed out. */
export const useAssistant = () => {
  const assistant = use(Context);
  if (!assistant) return null;
  const { open, isReady, state } = assistant;
  /** The model that this person brought, once it is known. */
  return { open, isReady, ownModel: state?.settings?.model };
};

/** Reads a few words into the object that a schema describes, or gives `undefined`. */
export type Understand = (
  input: UnderstandInput,
  signal?: AbortSignal,
) => Promise<Record<string, unknown> | undefined>;

/**
 * For a line that fills a form. The app never learns which model reads it. `undefined` while none
 * can, so nothing is sent then.
 */
export const useUnderstanding = (): Understand | undefined => {
  const assistant = use(Context);
  const client = assistant?.reader ? assistant.client : undefined;
  return useMemo(
    () =>
      client &&
      ((input, signal) =>
        client.assistant.understand(input, signal).then(
          ({ value }) => value,
          // What the app understood by itself stays.
          () => undefined,
        )),
    [client],
  );
};

/** Tells the assistant what is on the screen, so "this trip" means something. */
export const useOpenRecord = (record: OpenRecord | undefined) => {
  const target = use(Context)?.openRecord;
  const [type, id, title] = [record?.type, record?.id, record?.title];
  useEffect(() => {
    if (!target || !type || !id) return;
    const mine = { type, id, title: (title ?? '').slice(0, 200) };
    target.current = mine;
    return () => {
      if (target.current === mine) target.current = undefined;
    };
  }, [target, type, id, title]);
};

/** Stands in front of the avatar at the top right of every app. Shows nothing until it is set up in the settings. */
export const AssistantButton = () => {
  const assistant = use(Context);
  const { state } = useAccount();
  const user = state.status === 'signed-in' ? state.user.id : undefined;
  // Its words are still on the way. The place is kept, so nothing moves when they come.
  if (!assistant && user && isSetUpBy(user)) return <span className="ts-room" data-soon />;
  if (!assistant?.isReady) return null;
  return (
    <button
      type="button"
      className="ts-open"
      data-stays="ask"
      aria-label={assistant.text.open}
      onClick={() => assistant.open()}
    >
      <Face />
    </button>
  );
};
