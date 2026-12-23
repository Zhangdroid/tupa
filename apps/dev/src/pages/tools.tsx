import type { ToolEntry } from '../api';
import { api } from '../built';
import type { Example } from '../live/record';
import { useCopy } from '../content';
import { Console } from './console';
import { Page } from './kit';
import { Fields, Told } from './reference';

const Tools = ({ title, of }: { title: string; of: ToolEntry[] }) => {
  const { tools: words, api: api_ } = useCopy();
  return (
    <section className="part">
      <h2 className="t-heading">{title}</h2>
      <ul className="board tools">
        {of.map(({ name, about, takes }) => (
          <li key={name} id={name}>
            <code>{name}</code>
            <div>
              <p>
                <Told text={about} />
              </p>
              {takes.length ? (
                <details>
                  <summary>{api_.inside(takes.length)}</summary>
                  <Fields of={takes} />
                </details>
              ) : (
                <small>{words.nothing}</small>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

export const ToolsPage = ({ example }: { example: Example | undefined }) => {
  const { tools: words, nav } = useCopy();
  return (
    <Page title={words.title} lead={words.lead} tab={nav.tools}>
      <div className="request">
        <section className="part">
          <h2 className="t-heading">{words.connect}</h2>
          <ol className="how">
            {words.how.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>
            <a href="/guides/memory/connect-ai">{words.guide}</a>
          </p>
        </section>
        {example && <Console example={example} />}
      </div>
      <Tools title={words.reads} of={api.tools.filter(({ reads }) => reads)} />
      <Tools title={words.writes} of={api.tools.filter(({ reads }) => !reads)} />
    </Page>
  );
};
