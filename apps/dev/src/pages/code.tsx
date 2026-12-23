import { Grow, Icon } from '@tupa/controls';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useCopy } from '../content';
import { highlight, LANGUAGES, type Line, type Piece, readLines } from '../highlight';

const Pieces = ({ of }: { of: Piece[] }) =>
  of.map(({ text, is }, i) => (
    <span key={i} data-is={is}>
      {text}
    </span>
  ));

/** The name of the language, and a button that copies all of it. */
const Frame = ({
  code,
  language,
  children,
}: {
  code: string;
  language: string;
  children: ReactNode;
}) => {
  const { code: words } = useCopy();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <figure className="code">
      <figcaption>
        <span>{LANGUAGES[language]}</span>
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))}
        >
          {copied ? words.copied : words.copy}
        </button>
      </figcaption>
      {children}
    </figure>
  );
};

/** From here on an answer is long, and what lies deep in it is folded together. */
const LONG = 30;
const DEEP = 3;

const Json = ({ code, label }: { code: string; label: string }) => {
  const { code: words } = useCopy();
  const lines = useMemo(() => readLines(highlight(code, 'json')), [code]);
  const [folded, setFolded] = useState(
    () =>
      new Set(
        lines.length > LONG
          ? lines.flatMap(({ end, depth }, i) => (end && depth >= DEEP ? [i] : []))
          : [],
      ),
  );
  const rows: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const { pieces, end } = lines[i] as Line;
    // The loop moves on past what is folded, and the button must not.
    const at = i;
    const closed = end !== undefined && folded.has(i);
    rows.push(
      <span key={i} className="line">
        {end !== undefined && (
          <button
            type="button"
            className="fold"
            aria-expanded={!closed}
            aria-label={words.fold}
            onClick={() => {
              const next = new Set(folded);
              if (!next.delete(at)) next.add(at);
              setFolded(next);
            }}
          >
            <Icon name="right" />
          </button>
        )}
        <Pieces of={pieces} />
        {closed && (
          <>
            <span data-is="note"> … </span>
            <Pieces
              of={lines[end]!.pieces.map((piece, at) =>
                at ? piece : { ...piece, text: piece.text.trimStart() },
              )}
            />
          </>
        )}
        {'\n'}
      </span>,
    );
    if (closed) i = end;
  }
  return (
    <Grow>
      <pre tabIndex={0} aria-label={label} data-folds="">
        <code>{rows}</code>
      </pre>
    </Grow>
  );
};

export const Code = ({
  code,
  language,
  label,
}: {
  code: string;
  language: string;
  label?: string;
}) => {
  const { code: words } = useCopy();
  const isJson = language === 'json' && /^[[{]/.test(code);
  return (
    <Frame code={code} language={isJson || language !== 'json' ? language : ''}>
      {isJson ? (
        // Another answer folds afresh.
        <Json key={code} code={code} label={label ?? words.label} />
      ) : (
        <pre tabIndex={0} aria-label={label ?? words.label}>
          <code>
            <Pieces of={highlight(code, language === 'curl' ? 'bash' : language)} />
          </code>
        </pre>
      )}
    </Frame>
  );
};

/** A field for JSON. The colored text lies under what the person writes, letter on letter. */
export const Editor = ({
  value,
  label,
  onValueChange,
}: {
  value: string;
  label: string;
  onValueChange: (value: string) => void;
}) => {
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="editor">
      <div>
        <pre aria-hidden="true">
          <code>
            <Pieces of={highlight(value, 'json')} />
            {'\n'}
          </code>
        </pre>
        <textarea
          ref={field}
          value={value}
          aria-label={label}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          onChange={(event) => onValueChange(event.target.value)}
        />
      </div>
    </div>
  );
};
