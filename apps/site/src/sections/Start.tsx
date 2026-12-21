import { useState } from 'react';
import { useCopy } from '../content';
import { Lines } from './Lines';

export const Start = () => {
  const { start, footer } = useCopy();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(start.prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      getSelection()?.selectAllChildren(document.querySelector('.prompt p')!);
    }
  };
  return (
    <>
      <section className="start" id="start">
        <div className="wide split">
          <div>
            <h2>
              <Lines of={start.title} />
            </h2>
            <p className="lead">{start.lead}</p>
          </div>
          <div className="prompt">
            <p>{start.prompt}</p>
            <button onClick={() => void copy()}>{copied ? start.copied : start.copy}</button>
          </div>
        </div>
      </section>
      <footer>
        <div className="wide">
          <span className="logo">
            <img src="./tupa.svg" alt="" width="36" height="36" />
            Tupa
          </span>
          <p>{footer}</p>
        </div>
      </footer>
    </>
  );
};
