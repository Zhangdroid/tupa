import { Icon, Niche, type PathGroup } from '@tupa/controls';
import { type ReactNode, useCallback, useMemo } from 'react';
import type { ApiGroup, Field, RequestDetail } from '../api';
import { api, repository } from '../built';
import { useCopy } from '../content';
import { iconOfPart, kindsOf } from '../icons';
import type { Example } from '../live/record';
import { Console, Sample } from './console';
import { groupTools } from '../tools';
import { Page } from './kit';
import { Shelf } from './side';

type Request = ApiGroup['requests'][number];
export const hrefOf = (group: ApiGroup, request?: Request) =>
  `/api/${group.slug}${request ? `/${request.slug}` : ''}`;

const hrefOfType = (type: string) =>
  `/types/${api.types.find((known) => known.type === type)!.slug}`;
const kinds = kindsOf(api.types.map(({ type }) => type));

/** The name of a part of the API in the language of the reader. */
export const useNameOf = () => {
  const { api: words } = useCopy();
  return useCallback(({ slug, name }: ApiGroup) => words.parts[slug] ?? name, [words]);
};

const useGroups = (): PathGroup[] => {
  const { types, tools } = useCopy();
  const nameOf = useNameOf();
  return useMemo(
    () => [
      {
        id: 'tools',
        label: tools.name,
        icon: 'assistant' as const,
        href: '/tools',
        pages: groupTools(api.tools).flatMap((group) =>
          group.tools.map(({ name }) => ({ label: name, href: `/tools/${name}` })),
        ),
      },
      {
        id: 'types',
        label: types.name,
        icon: 'books' as const,
        href: '/types',
        pages: kinds.flatMap(({ types }) =>
          types.map((type) => ({ label: type, href: hrefOfType(type) })),
        ),
      },
      ...api.groups.map((group) => ({
        id: group.slug,
        label: nameOf(group),
        icon: iconOfPart(group.slug),
        href: hrefOf(group),
        pages: group.requests.map((request) => ({
          label: request.summary,
          href: hrefOf(group, request),
        })),
      })),
    ],
    [types, tools, nameOf],
  );
};
/** All parts of the API beside each of its pages. */
export const ApiFrame = ({ path, children }: { path: string; children: ReactNode }) => {
  const { nav, api: words } = useCopy();
  return (
    <Shelf label={nav.api} all={words.all} groups={useGroups()} path={path} next={words.next} dense>
      {children}
    </Shelf>
  );
};

/** What goes in or comes out, one value on a line. */
export const Fields = ({ of }: { of: Field[] }) => {
  const { api: words } = useCopy();
  return (
    <ul className="fields">
      {of.map(({ name, type, required, about, values, fields }) => (
        <li key={name}>
          <p>
            <code>{name}</code> <span>{type}</span>
            {required && <em>{words.required}</em>}
          </p>
          {about && (
            <p>
              <Told text={about} />
            </p>
          )}
          {values && (
            <p className="values">
              {values.map((value) => (
                <code key={value}>{value}</code>
              ))}
            </p>
          )}
          {fields && (
            <details>
              <summary>{words.inside(fields.length)}</summary>
              <Fields of={fields} />
            </details>
          )}
        </li>
      ))}
    </ul>
  );
};

export const Part = ({ title, of }: { title: string; of: Field[] }) =>
  of.length > 0 && (
    <section className="part">
      <h2 className="t-heading">{title}</h2>
      <Fields of={of} />
    </section>
  );

/** Text of the server, with its `code` in the font for code. */
export const Told = ({ text }: { text: string }) =>
  text
    .split('`')
    .map((part, i) => (i % 2 ? <code key={i}>{part}</code> : <span key={i}>{part}</span>));

const GuideLinks = ({ slugs }: { slugs: string[] }) => {
  const { api: words } = useCopy();
  const all = repository.guides.flatMap(({ guides }) => guides);
  const found = slugs.flatMap((slug) => all.find((guide) => guide.slug === slug) ?? []);
  if (!found.length) return null;
  return (
    <section className="part">
      <h2 className="t-heading">{words.guides}</h2>
      <ul className="board">
        {found.map(({ slug, title }) => (
          <li key={slug}>
            <a href={`/guides/${slug}`}>
              <b>{title}</b>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

const Address = ({ request }: { request: Request }) => (
  <code className="at">
    <b>{request.method}</b> {request.path}
  </code>
);

export const Reference = () => {
  const { api: words, nav, tools, types } = useCopy();
  const nameOf = useNameOf();
  return (
    <Page title={words.title} lead={words.lead} tab={nav.api}>
      <p>
        <a href="/openapi.json">{words.file}</a>
      </p>
      <ul className="board groups">
        <li>
          <a href="/tools">
            <Icon name="assistant" />
            <b>{tools.name}</b>
            <span>{tools.lead.replaceAll('*', '')}</span>
            <small>{words.count.tools(api.tools.length)}</small>
          </a>
        </li>
        <li>
          <a href="/types">
            <Icon name="books" />
            <b>{types.name}</b>
            <span>{types.lead.replaceAll('*', '')}</span>
            <small>{words.count.types(api.types.length)}</small>
          </a>
        </li>
        {api.groups.map((group) => (
          <li key={group.slug}>
            <a href={hrefOf(group)}>
              <Icon name={iconOfPart(group.slug)} />
              <b>{nameOf(group)}</b>
              <span>
                <Told text={group.about} />
              </span>
              <small>{words.count.requests(group.requests.length)}</small>
            </a>
          </li>
        ))}
      </ul>
      <section className="part">
        <h2 className="t-heading">{words.rules}</h2>
        <dl className="rules">
          {Object.values(words.rule).map(([name, text]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Page>
  );
};

export const GroupPage = ({ group }: { group: ApiGroup }) => {
  const { api: words } = useCopy();
  const name = useNameOf()(group);
  return (
    <Page
      title={`*${name}*`}
      lead={group.about.replaceAll('`', '')}
      tab={name}
      over={<a href="/api">{words.all}</a>}
    >
      <ul className="board requests">
        {group.requests.map((request) => (
          <li key={request.slug}>
            <a href={hrefOf(group, request)}>
              <b>{request.summary}</b>
              <Address request={request} />
            </a>
          </li>
        ))}
      </ul>
      <GuideLinks slugs={group.guides} />
    </Page>
  );
};

const Described = ({ request, detail }: { request: Request; detail: RequestDetail }) => {
  const { api: words } = useCopy();
  return (
    <div className="request">
      <div>
        {detail.about && (
          <p>
            <Told text={detail.about} />
          </p>
        )}
        {detail.open && <p className="note">{words.open}</p>}
        <Part title={words.path} of={detail.path} />
        <Part title={words.query} of={detail.query} />
        <Part title={words.headers} of={detail.headers} />
        <Part title={words.body} of={detail.body} />
        <Part title={words.answer} of={detail.answer} />
      </div>
      {detail.example ? (
        <Console example={detail.example} />
      ) : (
        <Sample request={request} body={detail.body} open={detail.open} />
      )}
    </div>
  );
};

export const RequestPage = ({
  group,
  request,
  detail,
}: {
  group: ApiGroup;
  request: Request;
  detail: RequestDetail;
}) => {
  const nameOf = useNameOf();
  return (
    <Page
      title={`*${request.summary}*`}
      tab={request.summary}
      over={<a href={hrefOf(group)}>{nameOf(group)}</a>}
    >
      <Address request={request} />
      <Described request={request} detail={detail} />
    </Page>
  );
};

export const Types = () => {
  const { types: words } = useCopy();
  return (
    <Page title={words.title} lead={words.lead} tab={words.name}>
      <p>
        <a href="/guides/build/app-data">{words.own}</a>
      </p>
      {kinds.map(({ id, icon, types }) => (
        <section key={id} className="kind">
          <h2 className="t-heading">
            <Niche icon={icon} />
            {words.kinds[id]}
          </h2>
          <ul>
            {types.map((type) => (
              <li key={type}>
                <a href={hrefOfType(type)}>
                  <code>{type}</code>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
};

/** What people do next with a type, in the part about records. */
const USES = ['POST /v1/records', 'GET /v1/records', 'GET /v1/schemas/{type}'];

export const TypePage = ({
  type,
  fields,
  example,
}: {
  type: string;
  fields: Field[];
  example: Example | undefined;
}) => {
  const { types: words } = useCopy();
  const uses = USES.flatMap((op) =>
    api.groups.flatMap((group) =>
      group.requests
        .filter(({ method, path }) => `${method} ${path}` === op)
        .map((request) => ({ group, request })),
    ),
  );
  return (
    <Page title={`*${type}*`} tab={type} over={<a href="/types">{words.all}</a>}>
      <div className="request">
        <div>
          <Part title={words.fields} of={fields} />
          <section className="part">
            <h2 className="t-heading">{words.uses}</h2>
            <ul className="board">
              {uses.map(({ group, request }) => (
                <li key={request.slug}>
                  <a href={hrefOf(group, request)}>
                    <b>{request.summary}</b>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
        {example && <Console example={example} />}
      </div>
    </Page>
  );
};
