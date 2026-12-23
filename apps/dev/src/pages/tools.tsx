import type { ToolEntry } from '../api';
import { api, details } from '../built';
import { useCopy } from '../content';
import { useLater } from '../later';
import { Console } from './console';
import { Page } from './kit';
import { Fields } from './reference';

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
              <p>{about}</p>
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

export const ToolsPage = () => {
  const { tools: words, nav } = useCopy();
  const call = api.groups.find(({ requests }) => requests.some(({ path }) => path === '/mcp'));
  const example = useLater(details[call?.slug ?? ''])?.['POST /mcp']?.example;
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
