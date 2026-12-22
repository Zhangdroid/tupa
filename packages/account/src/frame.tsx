import { Icon, type Scheme, setScheme, usePrefersDark } from '@tupa/controls';
import { type ReactNode, useEffect } from 'react';
import { accountMessages } from './messages';

/** The Tupa mark and name. It leads to the start page of the server, which also has the pictures. */
export const Brand = () => {
  const dark = usePrefersDark();
  return (
    <div className="ta-brand">
      <a href="/" aria-label="Tupa">
        <img src={dark ? '/icon-dark.svg' : '/icon.svg'} alt="" width="40" height="40" />
        <span>Tupa</span>
      </a>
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
/** Applies the colors that the person chose in any Tupa app on this server. */
export const useSavedScheme = () =>
  useEffect(() => {
    const apply = () => setScheme(savedScheme());
    apply();
    addEventListener('storage', apply);
    return () => removeEventListener('storage', apply);
  }, []);

export type PageLanguage = 'en' | 'zh-Hans';
export interface PageFooterProps {
  language: PageLanguage;
  onLanguageChange: (language: PageLanguage) => void;
  /** Whether the server answered. */
  online?: boolean;
  /** A short label after the address, such as "Test server". */
  note?: ReactNode;
}

/** Which server this is, and what a visitor may want to change before signing in. */
export const PageFooter = ({ language, onLanguageChange, online, note }: PageFooterProps) => {
  const text = accountMessages(language);
  const dark = usePrefersDark();
  const other = language === 'en' ? 'zh-Hans' : 'en';
  return (
    <footer className="ta-footer">
      <p>
        <i data-online={online ? '' : undefined} aria-hidden="true" />
        <span>{typeof location === 'undefined' ? '\u00a0' : location.host}</span>
        {note && <em>{note}</em>}
      </p>
      <nav aria-label={text.pageOptions}>
        <a href="https://tupa.one">{text.about}</a>
        <button type="button" lang={other} onClick={() => onLanguageChange(other)}>
          {other === 'en' ? 'English' : '简体中文'}
        </button>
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

/** Arches inside arches, from the Tupa mark. They stand behind the picture and frame it. */
export const Arches = () => (
  <svg className="ta-arches" viewBox="-180 -180 960 960" aria-hidden="true">
    {[250, 286, 326, 370, 420].map((radius, index) => (
      <path
        key={radius}
        pathLength="1"
        style={{ opacity: 0.34 - index * 0.06, animationDelay: `${0.15 + index * 0.12}s` }}
        d={`M${300 - radius} 900V${300}A${radius} ${radius} 0 0 1 ${300 + radius} 300V900`}
      />
    ))}
    {[-64, -38, -12, 18, 44, 70].map((angle, index) => {
      const radius = [286, 370, 326, 420, 286, 370][index]!;
      const turn = ((angle - 90) * Math.PI) / 180;
      return (
        <circle
          key={angle}
          cx={300 + radius * Math.cos(turn)}
          cy={300 + radius * Math.sin(turn)}
          r={index % 2 ? 3 : 4.5}
          data-warm={index % 3 === 1 ? '' : undefined}
        />
      );
    })}
  </svg>
);
