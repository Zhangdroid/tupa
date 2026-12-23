import { Button, Card, Segmented } from '@tupa/controls';
import { useRef, useState } from 'react';
import { type Language, writeCode } from '../code';
import { useCopy } from '../content';
import { request, startOver } from '../live/client';
import type { Field } from '../api';
import type { Example } from '../live/record';
import type { Answer } from '../live/samples';
import { Code, Editor } from './code';

type View = 'try' | Language;
type Shown = Answer & { took?: number };

const LANGUAGES = [
  { value: 'curl', label: 'curl' },
  { value: 'js', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
] as const;

/**
 * A request that can be read, changed and sent. A real server answers it, which runs in this page and
 * forgets everything with it.
 */
export const Console = ({ example }: { example: Example }) => {
  const { console: words } = useCopy();
  const [view, setView] = useState<View>('try');
  const [path, setPath] = useState(example.path);
  const [body, setBody] = useState(example.body ?? '');
  const [answer, setAnswer] = useState<Shown>(example.answer);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const asked = useRef(0);
  const own = { ...example, path, ...(body && { body }) };
  const send = async () => {
    const turn = ++asked.current;
    setState('busy');
    try {
      const next = await request(own);
      if (turn !== asked.current) return;
      setAnswer(next);
      setState('idle');
    } catch {
      if (turn === asked.current) setState('failed');
    }
  };
  return (
    <div className="console">
      <Card as="section" aria-label={words.request}>
        <Segmented
          aria-label={words.request}
          value={view}
          onValueChange={setView}
          items={[{ value: 'try', label: words.try }, ...LANGUAGES]}
        />
        {view === 'try' ? (
          <form
            className="ask"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <label className="address">
              <b>{example.method}</b>
              <input
                value={path}
                aria-label={words.address}
                spellCheck={false}
                autoCapitalize="off"
                onChange={(event) => setPath(event.target.value)}
              />
            </label>
            {example.body !== undefined && (
              <Editor value={body} label={words.body} onValueChange={setBody} />
            )}
            <Button type="submit" variant="primary" disabled={state === 'busy'}>
              {state === 'busy' ? words.sending : words.send}
            </Button>
          </form>
        ) : (
          <Code language={view} code={writeCode(view, own, example.as !== 'nobody')} />
        )}
      </Card>
      <section className="answer" aria-label={words.answer}>
        <header>
          <h2>{words.answer}</h2>
          <p role="status">
            {state === 'failed'
              ? words.failed
              : answer.took
                ? words.live(answer.status, answer.took)
                : words.example(answer.status)}
          </p>
          {answer.took && (
            <button
              type="button"
              className="link"
              onClick={() => {
                startOver();
                asked.current++;
                setAnswer(example.answer);
                setPath(example.path);
                setBody(example.body ?? '');
                setState('idle');
              }}
            >
              {words.reset}
            </button>
          )}
        </header>
        {answer.body && <Code language="json" code={answer.body} label={words.answer} />}
      </section>
    </div>
  );
};

const EMPTY: Record<string, unknown> = {
  'whole number': 0,
  number: 0,
  'true or false': true,
  object: {},
};
/** Names what a body needs, so that people only fill it in. */
const outline = (fields: Field[]): Record<string, unknown> =>
  Object.fromEntries(
    fields
      .filter(({ required }) => required)
      .map(({ name, type, values, fields: inside }) => {
        const one = inside ? outline(inside) : (values?.[0] ?? EMPTY[type] ?? type);
        return [name, type.startsWith('list') ? [one] : one];
      }),
  );

/** The code of a request that the server in this page cannot answer. */
export const Sample = ({
  request: { method, path },
  body,
  open,
}: {
  request: { method: string; path: string };
  body: Field[];
  open: boolean;
}) => {
  const { console: words } = useCopy();
  const [language, setLanguage] = useState<Language>('curl');
  const ready = {
    method,
    path,
    headers: body.length ? { 'Content-Type': 'application/json' } : {},
    ...(body.length && { body: JSON.stringify(outline(body), null, 2) }),
  };
  return (
    <div className="console">
      <Card as="section" aria-label={words.request}>
        <Segmented
          aria-label={words.request}
          value={language}
          onValueChange={setLanguage}
          items={LANGUAGES}
        />
        <Code
          language={language}
          code={writeCode(language, ready as Parameters<typeof writeCode>[1], !open)}
        />
      </Card>
      <p>{words.never}</p>
    </div>
  );
};
