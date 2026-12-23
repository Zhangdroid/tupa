import { Button, Ground } from '@tupa/controls';
import { useEffect, useState } from 'react';
import { Brand } from './frame';
import { matchLanguage } from './languages';
import { accountMessages, loadAccountMessages } from './messages';
import { reportProblem } from './problems';

/**
 * Stands where a page broke. Give it to the router of an app as `defaultErrorComponent`. It needs
 * nothing of the app around it, because that may be what broke.
 */
export const BrokenPage = ({ error }: { error: unknown }) => {
  const [language] = useState(() =>
    matchLanguage([document.documentElement.lang, ...navigator.languages]),
  );
  const [, setLoaded] = useState(false);
  useEffect(() => reportProblem(error, 'crash'), [error]);
  useEffect(() => {
    // English stands there without a connection.
    loadAccountMessages(language).then(
      () => setLoaded(true),
      () => {},
    );
  }, [language]);
  const text = accountMessages(language);
  return (
    <div className="ta-page">
      <Brand />
      <main className="ta-middle ta-broken" data-page>
        <h1 className="t-title">{text.broken}</h1>
        <p>{text.brokenHint}</p>
        <Button variant="primary" onClick={() => location.reload()}>
          {text.openAgain}
        </Button>
      </main>
      <Ground stones />
    </div>
  );
};
