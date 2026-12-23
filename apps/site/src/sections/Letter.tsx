import { AsyncButton } from '@tupa/controls';
import { useRef } from 'react';
import { logoHref } from '../address';
import { useCopy } from '../content';

/** What a person hands to their AI. */
export const Letter = ({ children }: { children: string }) => {
  const { start } = useCopy();
  const prompt = useRef<HTMLParagraphElement>(null);
  return (
    <article className="letter">
      <header>
        <span>{start.to}</span>
        <img src={logoHref()} alt="" width="46" height="46" />
      </header>
      <p ref={prompt}>{children}</p>
      <AsyncButton
        variant="primary"
        busy={start.copy}
        done={start.copied}
        action={() => navigator.clipboard.writeText(children)}
        onError={() => getSelection()?.selectAllChildren(prompt.current!)}
      >
        {start.copy}
      </AsyncButton>
    </article>
  );
};
