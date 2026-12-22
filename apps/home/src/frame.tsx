import { PageFooter } from '@tupa/account/react';
import { Icon } from '@tupa/controls';
import { useMessages } from './messages';
import { chooseLanguage, useLanguage } from './preferences';
import { useServer } from './setup-state';

export const Footer = () => {
  const text = useMessages();
  const server = useServer();
  return (
    <PageFooter
      language={useLanguage()}
      onLanguageChange={chooseLanguage}
      online={Boolean(server)}
      note={server?.sandbox && text.sandbox}
    />
  );
};

/** How far the setup has come. */
export const Progress = ({ step, of }: { step: number; of: number }) => {
  const text = useMessages();
  return (
    <div className="th-progress" role="img" aria-label={text.progress(step, of)}>
      {Array.from({ length: of }, (_, index) => (
        <i key={index} data-done={index < step ? '' : undefined} />
      ))}
      <span>{text.progress(step, of)}</span>
    </div>
  );
};

/** Why it is worth it, for someone who sees Tupa for the first time. */
export const Promises = () => {
  const text = useMessages();
  return (
    <ul className="th-promises">
      {text.promises.map(({ icon, title, detail }) => (
        <li key={title}>
          <Icon name={icon} />
          <div>
            <h2>{title}</h2>
            <p>{detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
};
