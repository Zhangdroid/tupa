import { createFileRoute, Link } from '@tanstack/react-router';
import { IntlProvider } from '@tupa/app-web/i18n';
import css from '../language/language.css?url';
import { LanguagePage } from '../language/page';
import { words } from '../language/words';
import { useLanguage } from '../messages';

export const Route = createFileRoute('/language')({
  head: ({ match }) => ({
    meta: [{ title: words[match.search.lang ?? 'en'].title }],
    links: [{ rel: 'stylesheet', href: css }],
  }),
  component: Page,
});

function Page() {
  const language = useLanguage();
  const t = words[language];
  return (
    <IntlProvider locale={language}>
      <LanguagePage
        t={t}
        controls={
          <Link to="/" search={(search) => search}>
            {t.controls}
          </Link>
        }
      />
    </IntlProvider>
  );
}
