import { AsyncButton, Card, Segmented } from '@tupa/controls';
import { useRef } from 'react';
import { LANGUAGES, useCopy, useLang, type Lang } from '../content';
import { Lines } from './Lines';

const languages = (Object.keys(LANGUAGES) as Lang[]).map((value) => ({
  value,
  label: LANGUAGES[value],
}));

export const Start = ({ onLang }: { onLang: (lang: Lang) => void }) => {
  const { nav, start, footer } = useCopy();
  const lang = useLang();
  const prompt = useRef<HTMLParagraphElement>(null);
  return (
    <>
      <section className="wide start" id="start">
        <div>
          <h2>
            <Lines of={start.title} />
          </h2>
          <p className="lead">{start.lead}</p>
        </div>
        <Card>
          <p ref={prompt}>{start.prompt}</p>
          <AsyncButton
            variant="primary"
            busy={start.copy}
            done={start.copied}
            action={() => navigator.clipboard.writeText(start.prompt)}
            onError={() => getSelection()?.selectAllChildren(prompt.current!)}
          >
            {start.copy}
          </AsyncButton>
        </Card>
      </section>
      <footer className="wide">
        <span className="logo">
          <img src="./tupa.svg" alt="" width="38" height="38" />
          Tupa
        </span>
        <p>{footer}</p>
        <Segmented
          aria-label={nav.language}
          surface="bar"
          items={languages}
          value={lang}
          onValueChange={onLang}
        />
      </footer>
    </>
  );
};
