import { isDemo } from './demo';
import {
  arrivalScript,
  Ground,
  Icon,
  nightScript,
  setScheme,
  usePrefersDark,
} from '@tupa/controls';
import { type ReactNode, useEffect } from 'react';
import { accountMessages } from './messages';
import { colorsKey, preferences } from './preferences';
import { usePreferences } from './use-preferences';

/** Where this app is served. Its icon is in its `public` folder. Only the main app has one for the night. */
const base = import.meta.env.BASE_URL;

/**
 * The icon of this app and its name, which lead to the start page of the server. Only the main app
 * is called Tupa alone and shows the lit door.
 * A note, such as the day, stands below the name. Children sit at the end.
 */
export const Brand = ({
  // The demo looks like a real server, so it says in the same place that it is not one.
  app = isDemo ? 'Demo' : undefined,
  note,
  children,
}: {
  app?: string;
  note?: ReactNode;
  children?: ReactNode;
}) => {
  const dark = usePrefersDark();
  return (
    <div className="ta-brand">
      <a href="/" aria-label={app ? `Tupa ${app}` : 'Tupa'}>
        <img
          src={`${base}${dark && base === '/' ? 'icon-dark' : 'icon'}.svg`}
          alt=""
          width="40"
          height="40"
          data-stays="mark"
        />
        <span>
          <b data-stays="word">Tupa</b>
          {app && <span> {app}</span>}
          {note && <small>{note}</small>}
        </span>
      </a>
      {children}
    </div>
  );
};

/**
 * For the head of every app, where it runs before the first frame. It applies the chosen colors, so
 * the page never flashes, and lets the app that the person comes from fade into this one.
 */
export const pageScript = `try{var s=localStorage.getItem('${colorsKey}');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}catch(e){}${nightScript}${arrivalScript}`;
/** Applies the colors that the person chose in any Tupa app. Call it once near the root. */
export const useSavedScheme = () => {
  const { colors } = usePreferences();
  // The first render of a page made ahead does not know the choice yet, so it is read here.
  useEffect(() => setScheme(preferences.values.colors ?? 'system'), [colors]);
};

export interface PageFooterProps {
  /** Follows the browser or the choice in the settings, such as `zh-Hans`. */
  language: string;
  /** Whether the server answered. Left out, the footer does not name the server. */
  online?: boolean;
  /** A short label after the address, such as "Test server". */
  note?: ReactNode;
}

/** The ground that the page stands on, and where it matters, which server this is. */
export const PageFooter = ({ language, online, note }: PageFooterProps) => {
  const text = accountMessages(language);
  const dark = usePrefersDark();
  return (
    <footer className="ta-footer">
      <Ground stones light="var(--ta-door)" className="ta-ground" />
      {online !== undefined && (
        <p>
          <i data-online={online ? '' : undefined} aria-hidden="true" />
          <span>{typeof location === 'undefined' ? '\u00a0' : location.host}</span>
          {note && <em>{note}</em>}
        </p>
      )}
      <nav aria-label={text.pageOptions}>
        <a href="https://tupa.one">{text.about}</a>
        <button
          type="button"
          aria-label={dark ? text.useLight : text.useDark}
          onClick={() => preferences.set('colors', dark ? 'light' : 'dark')}
        >
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
      </nav>
    </footer>
  );
};
