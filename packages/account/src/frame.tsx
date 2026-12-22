import { arrivalScript, Icon, type Scheme, setScheme, usePrefersDark } from '@tupa/controls';
import { type ReactNode, useEffect, useState } from 'react';
import { accountMessages } from './messages';

/** The Tupa mark and name, which lead to the start page of the server. Children sit at the end. */
export const Brand = ({ children }: { children?: ReactNode }) => {
  const dark = usePrefersDark();
  return (
    <div className="ta-brand">
      <a href="/" aria-label="Tupa">
        <img src={dark ? '/icon-dark.svg' : '/icon.svg'} alt="" width="40" height="40" />
        <span>Tupa</span>
      </a>
      {children}
    </div>
  );
};

// Every Tupa app on a server shares this key, so one choice applies to all of them.
const schemeKey = 'tupa.appearance';
const savedScheme = (): Scheme => {
  try {
    const saved = localStorage.getItem(schemeKey);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
};
const chooseScheme = (value: Scheme) => {
  setScheme(value);
  try {
    localStorage.setItem(schemeKey, value);
  } catch {
    // Private browsing can refuse storage. The choice applies until the page closes.
  }
};
/**
 * For the head of every app, where it runs before the first frame. It applies the chosen colors, so
 * the page never flashes, and lets the app that the person comes from fade into this one.
 */
export const pageScript = `try{var s=localStorage.getItem('${schemeKey}');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}catch(e){}${arrivalScript}`;
/** Applies the colors that the person chose in any Tupa app on this server. */
export const useSavedScheme = () =>
  useEffect(() => {
    const apply = () => setScheme(savedScheme());
    apply();
    addEventListener('storage', apply);
    return () => removeEventListener('storage', apply);
  }, []);

/** The color choice of a settings page. */
export const useSchemeChoice = (): [Scheme, (value: Scheme) => void] => {
  const [scheme, setChoice] = useState(savedScheme);
  return [
    scheme,
    (value) => {
      setChoice(value);
      chooseScheme(value);
    },
  ];
};

export interface PageFooterProps {
  /** Follows the browser or the choice in the settings, such as `zh-Hans`. */
  language: string;
  /** Whether the server answered. */
  online?: boolean;
  /** A short label after the address, such as "Test server". */
  note?: ReactNode;
}

/** Which server this is, and what a visitor may want to change before signing in. */
export const PageFooter = ({ language, online, note }: PageFooterProps) => {
  const text = accountMessages(language);
  const dark = usePrefersDark();
  return (
    <footer className="ta-footer">
      <p>
        <i data-online={online ? '' : undefined} aria-hidden="true" />
        <span>{typeof location === 'undefined' ? '\u00a0' : location.host}</span>
        {note && <em>{note}</em>}
      </p>
      <nav aria-label={text.pageOptions}>
        <a href="https://tupa.one">{text.about}</a>
        <button
          type="button"
          aria-label={dark ? text.useLight : text.useDark}
          onClick={() => chooseScheme(dark ? 'light' : 'dark')}
        >
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
      </nav>
    </footer>
  );
};

/** Fine lines that carry the page, like those on a drawing. Rules cross them in the styles. */
export const PageLines = () => <div className="ta-lines" aria-hidden="true" />;
