import { isDemo } from '@tupa/account/demo';
import { PageFooter } from '@tupa/account/react';
import { useMessages } from './messages';
import { useLanguage } from './preferences';
import { useServer } from './setup-state';

export const Footer = () => {
  const text = useMessages();
  const server = useServer();
  return (
    <PageFooter
      language={useLanguage()}
      online={isDemo || Boolean(server)}
      note={isDemo ? text.demo : server?.sandbox && text.sandbox}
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
