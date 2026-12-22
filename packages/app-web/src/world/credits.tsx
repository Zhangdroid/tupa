import { useTranslations } from '../i18n';

const link = (href: string) =>
  function Source(chunks: React.ReactNode) {
    return (
      <a href={href} target="_blank" rel="noreferrer">
        {chunks}
      </a>
    );
  };

/** Both sources ask to be named. Show it once in an app that uses them, such as in settings. */
export function WorldCredits() {
  const t = useTranslations('world');
  return (
    <p className="a-credit a-world-credit">
      {t.rich('credit', {
        places: link('https://www.geonames.org/'),
        weather: link('https://open-meteo.com/'),
        license: link('https://creativecommons.org/licenses/by/4.0/'),
      })}
    </p>
  );
}
