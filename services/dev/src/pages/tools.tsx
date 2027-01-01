import { useRouter } from '@tanstack/react-router';
import { Button, Headline, Niche, Segmented, Words } from '@tupa/controls';
import { useState } from 'react';
import type { ToolDetail, ToolEntry } from '../api';
import { api } from '../built';
import { useCopy } from '../content';
import { effectOf, groupTools, type ToolGroup } from '../tools';
import { Console } from './console';
import { Page, Swap } from './kit';
import { hrefOf, Part, Told } from './reference';

/** What a person says, and the tool that an assistant calls for it. */
const QUESTIONS = {
  find: 'get_context',
  plan: 'propose_trip_changes',
  note: 'create_note',
} as const;
type Question = keyof typeof QUESTIONS;

const Effect = ({ of }: { of: Pick<ToolEntry, 'name' | 'reads'> }) => {
  const { tools: words } = useCopy();
  const effect = effectOf(of);
  return (
    <span className="effect" data-is={effect}>
      {words.effect[effect]}
    </span>
  );
};

const Talk = ({ details }: { details: Record<string, ToolDetail> }) => {
  const { tools: words } = useCopy();
  const [question, setQuestion] = useState<Question>('find');
  const name = QUESTIONS[question];
  const { person, assistant } = words.questions[question];
  const { example } = details[name] ?? {};
  const tool = api.tools.find((one) => one.name === name);
  return (
    <section className="part talk">
      <Headline of={words.talk} />
      <p className="t-lead">
        <Words of={words.talkLead} />
      </p>
      <div className="request">
        <div>
          <Segmented
            aria-label={words.asks}
            surface="bar"
            value={question}
            onValueChange={setQuestion}
            items={(Object.keys(QUESTIONS) as Question[]).map((value) => ({
              value,
              label: words.questions[value].tab,
            }))}
          />
          <Swap of={question}>
            <p className="person">{person}</p>
            {tool && (
              <a className="called" href={`/tools/${name}`}>
                <Niche icon="assistant" />
                <code>{name}</code>
                <Effect of={tool} />
              </a>
            )}
            <p>{assistant}</p>
          </Swap>
        </div>
        {example && <Console example={example} />}
      </div>
    </section>
  );
};

const List = ({ of }: { of: ToolEntry[] }) => {
  const { tools: words } = useCopy();
  return (
    <ul className="board tools">
      {of.map((tool) => (
        <li key={tool.name}>
          <a href={`/tools/${tool.name}`}>
            <code>{tool.name}</code>
            <span>{words.about[tool.name] ?? tool.about}</span>
            <Effect of={tool} />
          </a>
        </li>
      ))}
    </ul>
  );
};

export const ToolsPage = ({ details }: { details: Record<string, ToolDetail> }) => {
  const { history } = useRouter();
  const { tools: words } = useCopy();
  const behind = api.groups.flatMap((group) =>
    group.requests.filter(({ path }) => path === '/mcp').map((request) => hrefOf(group, request)),
  );
  return (
    <Page title={words.title} lead={words.lead} tab={words.name}>
      <p className="actions">
        <Button variant="primary" onClick={() => history.push('/guides/memory/connect-ai')}>
          {words.guide}
        </Button>
        <a href="#every">{words.all}</a>
      </p>
      <Talk details={details} />
      <section className="part">
        <Headline of={words.connect} />
        <ol className="how">
          {words.how.map(([title, text], i) => (
            <li key={title}>
              <b>
                {i + 1}. {title}
              </b>
              <p>{text}</p>
            </li>
          ))}
        </ol>
        {behind[0] && (
          <p>
            <a href={behind[0]}>{words.request}</a>
          </p>
        )}
      </section>
      <section className="part" id="every">
        <Headline of={words.every} />
        {groupTools(api.tools).map(({ id, icon, tools }) => (
          <section key={id} className="purpose">
            <h3 className="t-heading">
              <Niche icon={icon} />
              {words.groups[id]}
            </h3>
            <List of={tools} />
          </section>
        ))}
      </section>
    </Page>
  );
};

export const ToolPage = ({
  tool,
  group,
  detail: { takes, example },
}: {
  tool: ToolEntry;
  group: ToolGroup;
  detail: ToolDetail;
}) => {
  const { tools: words } = useCopy();
  return (
    <Page
      title={`*${tool.name}*`}
      lead={`${words.about[tool.name] ?? tool.about}${words.does[effectOf(tool)]}`}
      tab={tool.name}
      over={
        <>
          <a href="/tools">{words.name}</a>
          <span>{words.groups[group.id]}</span>
        </>
      }
    >
      <div className="request">
        <div>
          <section className="part">
            <h2 className="t-heading">{words.told}</h2>
            <p>
              <Told text={tool.about} />
            </p>
          </section>
          {takes.length ? (
            <Part title={words.values} of={takes} />
          ) : (
            <p className="note">{words.nothing}</p>
          )}
        </div>
        {example && <Console example={example} />}
      </div>
    </Page>
  );
};
