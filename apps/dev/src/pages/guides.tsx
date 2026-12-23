import { guides, repository } from '../built';
import { useEffect, useState } from 'react';
import { useCopy } from '../content';
import type { Guide } from '../repository';
import { Page, SOURCE, Waiting } from './kit';

export const Guides = () => {
  const { guides: words, nav } = useCopy();
  return (
    <Page title={words.title} lead={words.lead} tab={nav.guides}>
      {repository.guides.map(({ title, guides: list }) => (
        <section key={title} className="part beside">
          <h2 className="t-heading">{title}</h2>
          <ul className="board">
            {list.map(({ slug, title }) => (
              <li key={slug}>
                <a href={`/guides/${slug}`}>
                  <b>{title}</b>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
};

export const GuidePage = ({ slug }: { slug: string }) => {
  const { guides: words } = useCopy();
  const [guide, setGuide] = useState<Guide | null>();
  useEffect(() => {
    let current = true;
    const fetched = guides[slug]?.() ?? Promise.reject(Error('No such guide.'));
    fetched.then(
      (module) => current && setGuide(module.default),
      () => current && setGuide(null),
    );
    return () => {
      current = false;
    };
  }, [slug]);
  // The part in the address was not there yet when the browser looked for it.
  useEffect(() => {
    if (guide)
      document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }, [guide]);
  const title =
    repository.guides.flatMap((group) => group.guides).find((one) => one.slug === slug)?.title ??
    '';
  return (
    <Page title={`*${title || slug}*`} tab={title}>
      <p className="over">
        <a href="/guides">{words.all}</a>
      </p>
      {guide ? (
        <div className="reading">
          <nav aria-label={words.here}>
            {guide.parts.map(({ id, title }) => (
              <a key={id} href={`#${id}`}>
                {title}
              </a>
            ))}
          </nav>
          <div>
            {/* Written in this repository and turned into HTML while the site was built. */}
            <div className="prose" dangerouslySetInnerHTML={{ __html: guide.html }} />
            <p className="source">
              <a href={`${SOURCE}/blob/main/${guide.path}`}>{words.source}</a>
            </p>
          </div>
        </div>
      ) : (
        <Waiting of={guide} />
      )}
    </Page>
  );
};
