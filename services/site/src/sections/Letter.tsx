import { AsyncButton } from '@tupa/controls';
import { useRef } from 'react';
import { logoHref } from '../address';
import { useCopy } from '../content';
import { count } from '../count';

/** What a person hands to their AI. `place` is the one it names, if someone chose it. */
export const Letter = ({
  children,
  place = 'any',
}: {
  children: string;
  place?: string | undefined;
}) => {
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
        action={() => {
          count(`copy:${place}`);
          return navigator.clipboard.writeText(children);
        }}
        onError={() => getSelection()?.selectAllChildren(prompt.current!)}
      >
        {start.copy}
      </AsyncButton>
    </article>
  );
};
