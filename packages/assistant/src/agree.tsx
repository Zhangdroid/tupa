import { Button } from '@tupa/controls';
import type { AssistantState } from '@tupa/schemas/assistant';
import { CloudError } from '@tupa/sdk';
import { useState } from 'react';
import { useAssistantContext } from './context';

/**
 * Asked once, before anything goes to the company that runs the model of the server. The name and
 * what it receives stand here and not behind a link, because this is what people agree to.
 */
export const Agree = ({
  offer: { host, company, terms },
  onAgreed,
  onLater,
  titled = false,
}: {
  offer: NonNullable<AssistantState['offer']>;
  onAgreed: () => void;
  /** Nothing is saved, so the question comes again when they come back. */
  onLater: () => void;
  /** Where no sheet carries the question as its title. */
  titled?: boolean;
}) => {
  const { client, setState, text } = useAssistantContext();
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);
  const words = text.agree(company);
  const agree = async () => {
    setProblem('');
    setSending(true);
    try {
      setState(await client.assistant.agree({ host, agreed: true }));
      onAgreed();
    } catch (error) {
      setProblem(error instanceof CloudError ? text.failures.failed : text.offline);
      setSending(false);
    }
  };
  return (
    <div className="ts-agree">
      {titled && <h3 className="t-heading">{words.title}</h3>}
      <p>{words.intro}</p>
      <ul>
        {words.what.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="ts-quiet">
        {words.later}{' '}
        <a href={terms} target="_blank" rel="noreferrer noopener">
          {words.terms}
        </a>
      </p>
      <p className="ts-refusal" role="alert">
        {problem}
      </p>
      <Button variant="primary" disabled={sending} onClick={() => void agree()}>
        {words.yes}
      </Button>
      <Button variant="ghost" onClick={onLater}>
        {words.no}
      </Button>
    </div>
  );
};
