import { preferences, regional } from '@tupa/account/preferences';
import { Button, Grow, IconButton, Sheet, TextArea } from '@tupa/controls';
import type { AssistantConversationSummary, AssistantPart } from '@tupa/schemas/assistant';
import {
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ChangeSetCard } from './change-set';
import type { Message, Refusal } from './conversation';
import { Earlier } from './earlier';
import type { AssistantMessages } from './messages';
import { Agree } from './agree';
import { canAnswer, offerOf, useAssistantContext } from './context';
import { Face } from './face';
import { RichText } from './rich-text';
import { SetUp } from './settings';
import {
  MicButton,
  useDictation,
  VoiceChoices,
  voiceIs,
  type VoiceState,
  VoiceWave,
} from '@tupa/voice';

type View = 'chat' | 'earlier' | 'settings' | 'agree';

/** The assistant itself: one conversation in a sheet, over whatever the person was doing. */
export const Chat = ({
  isOpen,
  onOpenChange,
  question,
  onAsked,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  question: string | undefined;
  onAsked: () => void;
}) => {
  const { client, text, language, app, conversation, state, setState, openRecord } =
    useAssistantContext();
  const { messages, loading, refusal } = useSyncExternalStore(
    conversation.subscribe,
    () => conversation.state,
  );
  const [view, setView] = useState<View>('chat');
  const [draft, setDraft] = useState('');
  const settings = state?.settings;
  const ready = state !== undefined && canAnswer(state);
  const offer = offerOf(state);
  const needsSetUp = state !== undefined && (!ready || refusal === 'off');
  const shown: View = !needsSetUp ? view : offer ? 'agree' : 'settings';
  const running = messages.at(-1)?.state === 'running';

  const ask = async (words: string) => {
    const wanted = words.trim();
    if (!wanted || running || !ready) return;
    setDraft('');
    setView('chat');
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    const accepted = await conversation.ask(wanted, {
      ...(app ? { app } : {}),
      ...(openRecord.current ? { open: openRecord.current } : {}),
      timeZone,
    });
    // What was typed is not lost, unless the person already types something else.
    if (!accepted) setDraft((now) => now || wanted);
  };
  useEffect(() => {
    // Taken back on another device, so ask again who answers.
    if (refusal === 'off') client.assistant.state().then(setState, () => {});
  }, [client, refusal, setState]);
  const asking = useRef(ask);
  asking.current = ask;
  useEffect(() => {
    if (!question || !ready || !isOpen || loading) return;
    onAsked();
    void asking.current(question);
  }, [isOpen, loading, onAsked, question, ready]);

  /* Speaking */
  const typed = useRef('');
  const voice = useDictation({
    language: regional(language, preferences.values),
    // What is said follows what stood there.
    onText: (heard) => setDraft([typed.current, heard].filter(Boolean).join(' ')),
  });
  const { listening, busy } = voiceIs(voice);
  /** Whoever sends while they speak wants all of it sent, also the last word. */
  const sends = useRef(false);
  const latest = useRef(draft);
  latest.current = draft;
  const send = () => {
    if (!busy) return void ask(draft);
    sends.current = true;
    voice.stop();
  };
  useEffect(() => {
    if (busy || !sends.current) return;
    sends.current = false;
    void asking.current(latest.current);
  }, [busy]);
  const { cancel } = voice;
  const isWriting = isOpen && shown === 'chat';
  useEffect(() => {
    if (!isWriting) cancel();
  }, [cancel, isWriting]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter also accepts a word while writing Chinese or Japanese.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    if (matchMedia('(pointer: coarse)').matches) return;
    event.preventDefault();
    send();
  };

  return (
    <Sheet
      open={isOpen}
      onOpenChange={onOpenChange}
      title={
        shown === 'earlier'
          ? text.earlier
          : offer && shown === 'agree'
            ? text.agree(offer.company).title
            : text.title
      }
      footer={
        shown === 'chat' && (
          <form
            className="ts-ask"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <p className="ts-refusal" role="alert">
              {refusal && refusal !== 'off' && refused(refusal, text)}
            </p>
            <Grow>
              {voice.state !== 'idle' && (
                <>
                  <p
                    className="ts-voice"
                    role="status"
                    data-problem={failed.has(voice.state) ? '' : undefined}
                  >
                    {listening && <VoiceWave />}
                    {text.voiceIs(voice.state, voice.maker)}
                  </p>
                  <VoiceChoices voice={voice} t={text.voice} />
                </>
              )}
            </Grow>
            <div className="ts-write">
              <div className="ts-field" data-voice={voice.able || undefined}>
                <TextArea
                  label={text.ask}
                  rows={1}
                  maxLength={20_000}
                  enterKeyHint="enter"
                  value={draft}
                  readOnly={listening}
                  onChange={(event) => {
                    // Whoever types no longer needs to know why nothing was heard.
                    if (!busy) cancel();
                    setDraft(event.target.value);
                  }}
                  onKeyDown={onKeyDown}
                />
                {voice.able && (
                  <MicButton
                    voice={voice}
                    t={text.voice}
                    onSpeak={() => {
                      typed.current = draft.trim();
                    }}
                  />
                )}
              </div>
              {running ? (
                // As wide as the arrow, so that nothing beside it moves.
                <Button
                  className="t-icon-only ts-stop"
                  aria-label={text.stop}
                  onClick={() => conversation.stop()}
                >
                  <i aria-hidden="true" />
                </Button>
              ) : (
                <IconButton
                  icon="arrow-up"
                  type="submit"
                  variant="primary"
                  label={text.send}
                  disabled={!draft.trim() || !ready || loading}
                />
              )}
            </div>
            <div className="ts-more">
              <Button variant="ghost" onClick={() => setView('earlier')}>
                {text.earlier}
              </Button>
              <Button
                variant="ghost"
                disabled={!messages.length}
                onClick={() => conversation.reset()}
              >
                {text.fresh}
              </Button>
              {/* Only a model that the person chose. Who runs the one of the server stands where they
                  agreed to it, and in the settings. */}
              {settings && (
                <Button variant="ghost" onClick={() => setView('settings')}>
                  {settings.model}
                </Button>
              )}
            </div>
          </form>
        )
      }
    >
      {isOpen && offer && shown === 'agree' && (
        <Agree
          offer={offer}
          onAgreed={() => {
            conversation.clearRefusal();
            setView('chat');
          }}
          onLater={() => {
            onAsked();
            onOpenChange(false);
          }}
        />
      )}
      {isOpen && shown === 'settings' && (
        <SetUp
          onDone={() => {
            conversation.clearRefusal();
            setView('chat');
          }}
          onBack={needsSetUp ? undefined : () => setView('chat')}
        />
      )}
      {isOpen && shown === 'earlier' && (
        <Earlier
          onBack={() => setView('chat')}
          onChoose={({ id }: AssistantConversationSummary) => {
            setView('chat');
            void conversation.open(id);
          }}
        />
      )}
      {isOpen && shown === 'chat' && (
        <div className="ts-chat">
          {messages.length ? (
            <Messages
              messages={messages}
              onAgain={(words) => void ask(words)}
              onSettings={() => setView('settings')}
            />
          ) : (
            <Start loading={loading || !state} onAsk={(words) => void ask(words)} />
          )}
        </div>
      )}
    </Sheet>
  );
};

/** What the voice says when it gave up. */
const failed = new Set<VoiceState>(['unheard', 'refused', 'noMicrophone', 'missing', 'offline']);

const refused = (refusal: Exclude<Refusal, 'off'>, text: AssistantMessages) =>
  ({
    offline: text.offline,
    busy: text.busyElsewhere,
    full: text.full,
    limited: text.limited,
    failed: text.failures.failed,
  })[refusal];

const Start = ({ loading, onAsk }: { loading: boolean; onAsk: (words: string) => void }) => {
  const { text, app } = useAssistantContext();
  if (loading) return <p className="ts-quiet">{text.loading}</p>;
  return (
    <div className="ts-start">
      <Face size={56} />
      <p>{text.intro}</p>
      {text.ideas[app === 'trip' ? 'trip' : 'other'].map((idea) => (
        <Button key={idea} onClick={() => onAsk(idea)}>
          {idea}
        </Button>
      ))}
    </div>
  );
};

const Messages = ({
  messages,
  onAgain,
  onSettings,
}: {
  messages: readonly Message[];
  onAgain: (words: string) => void;
  onSettings: () => void;
}) => {
  const { text } = useAssistantContext();
  const list = useRef<HTMLDivElement>(null);
  /** Follows the answer until the person scrolls up to read. */
  const follows = useRef(true);
  useEffect(() => {
    const scroller = list.current?.closest('.t-sheet-body');
    if (!scroller) return;
    let top = 0;
    const onScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      if (scrollHeight - scrollTop - clientHeight < 40) follows.current = true;
      else if (scrollTop < top) follows.current = false;
      top = scrollTop;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const size = new ResizeObserver(() => {
      if (follows.current) scroller.scrollTop = scroller.scrollHeight;
    });
    size.observe(list.current!);
    size.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      size.disconnect();
    };
  }, []);
  const count = messages.length;
  const newest = messages
    .flatMap(({ parts }) => parts)
    .findLast((part) => part.type === 'change-set')?.id;
  useLayoutEffect(() => {
    follows.current = true;
    const scroller = list.current?.closest('.t-sheet-body');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [count]);

  return (
    <div ref={list} className="ts-messages" role="log" aria-label={text.title}>
      {messages.map((message, index) =>
        message.role === 'user' ? (
          <p key={message.id} className="ts-question">
            <span className="ts-hidden">{text.you}: </span>
            {message.parts.map((part) => (part.type === 'text' ? part.text : ''))}
          </p>
        ) : (
          <Answer
            key={message.id}
            message={message}
            newest={newest}
            {...(index === count - 1
              ? {
                  onAgain: () => {
                    const [part] = messages[index - 1]?.parts ?? [];
                    if (part?.type === 'text') onAgain(part.text);
                  },
                  onSettings,
                }
              : {})}
          />
        ),
      )}
    </div>
  );
};

/** One line for tools that ran one after the other, because a person cares about the outcome. */
type Shown =
  | Exclude<AssistantPart, { type: 'tool' }>
  | { type: 'tools'; proposes: boolean; busy: boolean; ok: boolean };
export function shownParts(parts: readonly AssistantPart[]): Shown[] {
  const shown: Shown[] = [];
  for (const part of parts) {
    if (part.type !== 'tool') {
      shown.push(part);
      continue;
    }
    const proposes = part.name.startsWith('propose_');
    const last = shown.at(-1);
    const next = { type: 'tools' as const, proposes, busy: part.ok === undefined, ok: !!part.ok };
    if (last?.type === 'tools' && last.proposes === proposes) shown[shown.length - 1] = next;
    else shown.push(next);
  }
  // The card itself says that something was prepared.
  return shown.filter(
    (part, index) =>
      !(part.type === 'tools' && part.proposes && part.ok) ||
      !shown.slice(index).some((later) => later.type === 'change-set'),
  );
}

const Answer = ({
  message: { state, parts, failure },
  newest,
  onAgain,
  onSettings,
}: {
  message: Message;
  newest: string | undefined;
  onAgain?: () => void;
  onSettings?: () => void;
}) => {
  const { text, language, state: assistant } = useAssistantContext();
  const renewsAt = assistant?.server?.renewsAt;
  const clock = (time: string) =>
    new Intl.DateTimeFormat(regional(language, preferences.values), { timeStyle: 'short' }).format(
      new Date(time),
    );
  /** What another try would not change. */
  const inSettings =
    failure !== undefined &&
    ['key_rejected', 'no_credit', 'model_missing', 'used_up'].includes(failure);
  const running = state === 'running';
  const shown = shownParts(parts);
  const last = shown.at(-1);
  const waits = running && last?.type !== 'text' && !(last?.type === 'tools' && last.busy);
  return (
    <div className="ts-answer" aria-busy={running}>
      {shown.map((part, index) =>
        part.type === 'text' ? (
          <div key={index} className="ts-words">
            <RichText text={part.text} />
          </div>
        ) : part.type === 'change-set' ? (
          <ChangeSetCard key={part.id} id={part.id} newest={newest} />
        ) : (
          <p key={index} className="ts-quiet">
            {part.busy && running
              ? part.proposes
                ? text.preparing
                : text.looking
              : part.proposes
                ? part.ok
                  ? text.prepared
                  : text.notPrepared
                : text.looked}
          </p>
        ),
      )}
      {waits && <Thinking />}
      {state === 'stopped' && <p className="ts-quiet">{text.stopped}</p>}
      {state === 'failed' && (
        <div className="ts-failure" role="alert">
          <p>
            {text.failures[failure ?? 'failed']}
            {failure === 'used_up' && renewsAt && onAgain && text.renews(clock(renewsAt))}
          </p>
          {onAgain && failure !== 'declined' && (
            <Button onClick={inSettings ? onSettings : onAgain}>
              {failure === 'used_up' ? text.ownKey : inSettings ? text.openSettings : text.again}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

/** Counts after a moment, so a long thought does not look like a broken page. */
const Thinking = () => {
  const { text } = useAssistantContext();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="ts-quiet ts-thinking t-num" aria-live="off">
      <Face busy size={28} />
      {seconds < 3 ? text.thinking : text.seconds(seconds)}
    </p>
  );
};
