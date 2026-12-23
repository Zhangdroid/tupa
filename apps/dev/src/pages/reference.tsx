import type { ReactNode } from 'react';
import type { ApiGroup, Field, RequestDetail } from '../api';
import { api, details, recordTypes, repository } from '../built';
import { useCopy } from '../content';
import { useLater } from '../later';
import { Console, Sample } from './console';
import { Page, Waiting } from './kit';

type Request = ApiGroup['requests'][number];
export const hrefOf = (group: ApiGroup, request?: Request) =>
  `/api/${group.slug}${request ? `/${request.slug}` : ''}`;

/** All parts of the API at the side. The one that is open shows what is in it. */
const Shelf = ({
  group,
  request,
  type,
  children,
}: {
  group?: ApiGroup;
  request?: Request;
  type?: string | true;
  children: ReactNode;
}) => {
  const { nav, types } = useCopy();
  const current = (is: boolean) => (is ? 'page' : undefined);
  return (
    <div className="shelf">
      <nav aria-label={nav.api}>
        <ul>
          {api.groups.map((one) => (
            <li key={one.slug}>
              <a href={hrefOf(one)} aria-current={current(one === group && !request)}>
                {one.name}
              </a>
              {one === group && (
                <ul>
                  {one.requests.map((each) => (
                    <li key={each.slug}>
                      <a href={hrefOf(one, each)} aria-current={current(each === request)}>
                        {each.summary}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          <li>
            <a href="/types" aria-current={current(type === true)}>
              {types.name}
            </a>
            {type && (
              <ul>
                {api.types.map((one) => (
                  <li key={one.slug}>
                    <a href={`/types/${one.slug}`} aria-current={current(type === one.type)}>
                      {one.type}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        </ul>
      </nav>
      {children}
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
          {about && <p>{about}</p>}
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
const Told = ({ text }: { text: string }) =>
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
    <Shelf>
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
    </Shelf>
  );
};

export const GroupPage = ({ group }: { group: ApiGroup }) => {
  const { api: words } = useCopy();
  return (
    <Shelf group={group}>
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
    </Shelf>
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

export const RequestPage = ({ group, request }: { group: ApiGroup; request: Request }) => {
  const all = useLater(details[group.slug]);
  const detail = all?.[`${request.method} ${request.path}`];
  return (
    <Shelf group={group} request={request}>
      <Page
        title={`*${request.summary}*`}
        tab={request.summary}
        over={<a href={hrefOf(group)}>{group.name}</a>}
      >
        <Address request={request} />
        {detail ? <Described request={request} detail={detail} /> : <Waiting of={all && null} />}
      </Page>
    </Shelf>
  );
};

export const Types = () => {
  const { types: words } = useCopy();
  return (
    <Shelf type>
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
    </Shelf>
  );
};

export const TypePage = ({ type }: { type: string }) => {
  const { types: words } = useCopy();
  const all = useLater(recordTypes);
  return (
    <Shelf type={type}>
      <Page title={`*${type}*`} tab={type} over={<a href="/types">{words.all}</a>}>
        <p>
          <a href="/api/records/create-a-record">{words.save}</a>
        </p>
        {all?.[type] ? <Part title={words.fields} of={all[type]} /> : <Waiting of={all && null} />}
      </Page>
    </Shelf>
  );
};
