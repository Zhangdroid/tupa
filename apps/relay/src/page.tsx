import { matchLanguage } from '@tupa/account/languages';
import { loadAccountMessages, PageFooter, useSavedScheme, WelcomePage } from '@tupa/account/react';
import { AsyncButton, Stage, TextField, usePrefersDark, Words } from '@tupa/controls';
import { Scene } from '@tupa/scenes';
import { type ReactNode, useEffect, useState } from 'react';
import { messages } from './messages';
import type { Problem } from './relay';

const language = matchLanguage(navigator.languages);
const text = messages[language];
/** In the browser only, so that nobody types it a second time. */
const LAST = 'tupa.relay.address';
const remembered = () => {
  try {
    return localStorage.getItem(LAST) ?? '';
  } catch {
    return '';
  }
};
/** What someone typed, as they would say it. */
const hostOf = (typed: string) =>
  URL.parse(/:\/\//.test(typed) ? typed : `https://${typed.trim()}`)?.host ?? typed.trim();

const Mark = () => {
  const dark = usePrefersDark();
  return (
    <div className="ta-brand">
      <a href="https://tupa.one" aria-label="Tupa">
        <img src={`/my/${dark ? 'icon-dark' : 'icon'}.svg`} alt="" width="40" height="40" />
        <span>
          <b>Tupa</b>
        </span>
      </a>
    </div>
  );
};

const Frame = ({ step, children }: { step: string; children: ReactNode }) => (
  <WelcomePage
    header={<Mark />}
    footer={<PageFooter language={language} />}
    artwork={
      <Scene
        scene="bridge"
        className="tr-scene"
        spill
        quiet=".ta-form"
        ground=".ta-artwork .t-ground, .ta-ground"
      />
    }
    step={step}
  >
    {children}
  </WelcomePage>
);

/** Someone came here without a question from ChatGPT, or with one that is not valid any more. */
const Nothing = ({ title, hint }: { title: string; hint: string }) => (
  <Frame step="nothing">
    <header>
      <h1 className="t-title">{title}</h1>
      <p>{hint}</p>
    </header>
  </Frame>
);

class Refused extends Error {}

const Address = () => {
  const [address, setAddress] = useState(remembered);
  const [problem, setProblem] = useState('');
  const next = async () => {
    const typed = address.trim();
    const refuse = (message: string) => {
      setProblem(message);
      return new Refused(message);
    };
    setProblem('');
    if (!typed) throw refuse(text.problems.empty(''));
    let answer: { to?: string; problem?: Problem };
    try {
      const response = await fetch('/my/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: location.search, address: typed }),
      });
      answer = (await response.json()) as typeof answer;
    } catch {
      throw refuse(text.offline);
    }
    const { to, problem: found = 'silent' } = answer;
    if (!to) throw refuse(text.problems[found](hostOf(typed)));
    try {
      localStorage.setItem(LAST, hostOf(typed));
    } catch {
      // Then it is typed again the next time.
    }
    // Let the button confirm first.
    setTimeout(() => location.assign(to), 500);
  };
  return (
    <Frame step="address">
      <form noValidate onSubmit={(event) => event.preventDefault()}>
        <header>
          <h1 className="t-title">
            <Words of={text.title} />
          </h1>
          <p>{text.intro}</p>
        </header>
        <TextField
          label={text.address}
          example="tupa.example.com"
          type="text"
          inputMode="url"
          name="address"
          autoComplete="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={address}
          onChange={({ target }) => {
            setAddress(target.value);
            setProblem('');
          }}
        />
        {/* A sentence can take two lines, which is more than the field has room for. */}
        <p className="ta-problem tr-problem" role="alert">
          {problem}
        </p>
        <AsyncButton
          type="submit"
          variant="primary"
          action={next}
          onError={() => {}}
          busy={text.looking}
          done={text.found}
          stays
        >
          {text.next}
        </AsyncButton>
        <p className="tr-note">
          {text.passes} <a href="https://tupa.one/privacy#relay">{text.privacy}</a>
        </p>
        <nav className="tr-ways">
          <a className="ta-link" href="https://tupa.one/install">
            {text.install}
          </a>
          <a className="ta-link" href={`/my/cancel${location.search}`}>
            {text.cancel}
          </a>
        </nav>
      </form>
    </Frame>
  );
};

export const Page = () => {
  const [isReady, setReady] = useState(false);
  useSavedScheme();
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = text.tab;
    void loadAccountMessages(language).finally(() => setReady(true));
  }, []);
  const { request } = document.documentElement.dataset;
  return (
    <Stage>
      {!isReady ? null : request === 'ready' ? (
        <Address />
      ) : request === 'none' ? (
        <Nothing title={text.start} hint={text.startHint} />
      ) : (
        <Nothing title={text.over} hint={text.overHint} />
      )}
    </Stage>
  );
};
