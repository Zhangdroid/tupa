import type { ReactNode } from 'react';
import type { ApiGroup, Field, RequestDetail } from '../api';
import { api, repository } from '../built';
import { useCopy } from '../content';
import { Console, Sample } from './console';
import { Page } from './kit';
import { Onward, Side, type SideGroup } from './side';

type Request = ApiGroup['requests'][number];
export const hrefOf = (group: ApiGroup, request?: Request) =>
  `/api/${group.slug}${request ? `/${request.slug}` : ''}`;

const useGroups = (): SideGroup[] => {
  const { types } = useCopy();
  return [
    ...api.groups.map((group) => ({
      title: group.name,
      href: hrefOf(group),
      items: group.requests.map((request) => ({
        title: request.summary,
        href: hrefOf(group, request),
      })),
    })),
    {
      title: types.name,
      href: '/types',
      items: api.types.map(({ slug, type }) => ({ title: type, href: `/types/${slug}` })),
    },
  ];
};
/** All parts of the API at the side of each of its pages. */
export const ApiFrame = ({ path, children }: { path: string; children: ReactNode }) => {
  const { nav, api: words } = useCopy();
  const groups = useGroups();
  return (
    <div className="shelf" data-area>
      <Side label={nav.api} groups={groups} path={path} />
      <div data-view>
        {children}
        <Onward groups={groups} path={path} label={words.next} />
      </div>
    </div>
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

const Part = ({ title, of }: { title: string; of: Field[] }) =>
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
  const { api: words, nav, types } = useCopy();
  return (
    <Page title={words.title} lead={words.lead} tab={nav.api}>
      <p>
        <a href="/openapi.json">{words.file}</a>
      </p>
      <ul className="board groups">
        {api.groups.map((group) => (
          <li key={group.slug}>
            <a href={hrefOf(group)}>
              <b>{group.name}</b>
              <span>
                <Told text={group.about} />
              </span>
              <small>{group.requests.length}</small>
            </a>
          </li>
        ))}
        <li>
          <a href="/types">
            <b>{types.name}</b>
            <span>{types.lead.replaceAll('*', '')}</span>
            <small>{api.types.length}</small>
          </a>
        </li>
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
  return (
    <Page
      title={`*${group.name}*`}
      lead={group.about.replaceAll('`', '')}
      tab={group.name}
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
}) => (
  <Page
    title={`*${request.summary}*`}
    tab={request.summary}
    over={<a href={hrefOf(group)}>{group.name}</a>}
  >
    <Address request={request} />
    <Described request={request} detail={detail} />
  </Page>
);

export const Types = () => {
  const { types: words } = useCopy();
  return (
    <Page title={words.title} lead={words.lead} tab={words.name}>
      <p>
        <a href="/guides/build/app-data">{words.own}</a>
      </p>
      <ul className="board columns">
        {api.types.map(({ slug, type }) => (
          <li key={slug}>
            <a href={`/types/${slug}`}>
              <code>{type}</code>
            </a>
          </li>
        ))}
      </ul>
    </Page>
  );
};

export const TypePage = ({ type, fields }: { type: string; fields: Field[] }) => {
  const { types: words } = useCopy();
  return (
    <Page title={`*${type}*`} tab={type} over={<a href="/types">{words.all}</a>}>
      <p>
        <a href="/api/records/create-a-record">{words.save}</a>
      </p>
      <Part title={words.fields} of={fields} />
    </Page>
  );
};
