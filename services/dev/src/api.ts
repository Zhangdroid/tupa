import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { type Plugin, runnerImport } from 'vite-plus';
import type { Example, Operation, Recorded, Schema, Spec } from './live/record';
import type { GuideGroup } from './repository';

/** What the pages need to know about the API. All of it comes from a server that ran during the build. */
export interface Api {
  groups: ApiGroup[];
  types: { slug: string; type: string }[];
  tools: ToolEntry[];
  values: Record<string, string>;
}
export interface ApiGroup {
  slug: string;
  name: string;
  about: string;
  guides: string[];
  requests: { slug: string; method: string; path: string; summary: string }[];
}
export interface ToolEntry {
  name: string;
  about: string;
  /** Changes nothing. */
  reads: boolean;
}
export interface ToolDetail {
  takes: Field[];
  example?: Example;
}
/** One value of a request or an answer. Values inside it follow in `fields`. */
export interface Field {
  name: string;
  type: string;
  required: boolean;
  about?: string;
  values?: string[];
  fields?: Field[];
}
export interface RequestDetail {
  about?: string;
  /** Works without signing in. */
  open: boolean;
  path: Field[];
  query: Field[];
  headers: Field[];
  body: Field[];
  answer: Field[];
  example?: Example;
}
export interface Change {
  day: string;
  kind: 'new' | 'fixed';
  part: string;
  text: string;
  pull?: number;
}

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const list = (value: unknown) => (Array.isArray(value) ? (value as Schema[]) : []);
const FORMATS: Record<string, string> = {
  uuid: 'UUID',
  date: 'day',
  'date-time': 'time',
  uri: 'address',
  email: 'mail address',
  binary: 'bytes',
};

/** Reads JSON Schema into rows that a person can read. */
export const readFields = (root: Schema, spec?: Spec) => {
  const follow = (schema: Schema): Schema => {
    if (typeof schema.$ref !== 'string') return schema;
    const [, ...path] = schema.$ref.split('/');
    const found = path.reduce<unknown>(
      (at, part) => (at as Schema | undefined)?.[part.replace(/~1/g, '/')],
      spec && schema.$ref.startsWith('#/components') ? spec : root,
    );
    // One that contains itself has no end.
    return found === undefined || found === schema ? {} : (found as Schema);
  };
  const choices = (schema: Schema) =>
    [...list(schema.anyOf), ...list(schema.oneOf)]
      .map(follow)
      .filter(({ type }) => type !== 'null');
  const typeOf = (given: Schema, depth: number): string => {
    const schema = follow(given);
    if (schema.const !== undefined) return JSON.stringify(schema.const);
    if (Array.isArray(schema.enum)) return 'one of';
    const several = choices(schema);
    if (several.length) {
      const names = [...new Set(several.map((one) => typeOf(one, depth + 1)))];
      return names.length > 3 ? 'any value' : names.join(' or ');
    }
    const type = Array.isArray(schema.type)
      ? (schema.type as string[]).find((one) => one !== 'null')
      : (schema.type as string | undefined);
    if (type === 'array') {
      const inside = depth > 3 ? '' : typeOf((schema.items as Schema) ?? {}, depth + 1);
      return !inside || inside === 'any value' ? 'list' : `list of ${inside}`;
    }
    if (type === 'string') return FORMATS[schema.format as string] ?? 'text';
    return (
      { integer: 'whole number', number: 'number', boolean: 'true or false', object: 'object' }[
        type ?? ''
      ] ?? 'any value'
    );
  };
  const inside = (given: Schema, depth: number): Field[] => {
    const schema = follow(given);
    if (depth > 3) return [];
    if (schema.items) return inside(schema.items as Schema, depth);
    const several = choices(schema);
    // Several forms of one thing: a value is required only if every form requires it.
    const forms = several.length ? several : [schema, ...list(schema.allOf).map(follow)];
    const names = new Map<string, Schema>();
    for (const form of forms)
      for (const [name, value] of Object.entries((form.properties as Schema | undefined) ?? {}))
        if (!names.has(name)) names.set(name, value as Schema);
    const isRequired = (name: string) =>
      several.length
        ? several.every(({ required }) => (required as string[] | undefined)?.includes(name))
        : forms.some(({ required }) => (required as string[] | undefined)?.includes(name));
    return [...names].map(([name, value]) => row(name, value, isRequired(name), depth + 1));
  };
  const row = (name: string, given: Schema, required: boolean, depth = 0): Field => {
    const schema = follow(given);
    const element = schema.items ? follow(schema.items as Schema) : schema;
    const values =
      (element.enum as unknown[] | undefined) ??
      (() => {
        const several = choices(element);
        const fixed = several.map((one) => one.const).filter((one) => one !== undefined);
        return fixed.length === several.length ? fixed : [];
      })();
    const fields = inside(schema, depth);
    const about = (given.description ?? schema.description) as string | undefined;
    return {
      name,
      type: typeOf(schema, 0),
      required,
      ...(about && { about }),
      ...(values.length && { values: values.map(String) }),
      ...(fields.length && { fields }),
    };
  };
  return { inside: () => inside(root, 0), row };
};

const detailOf = (operation: Operation, spec: Spec, example?: Example): RequestDetail => {
  const place = (where: string) =>
    operation.parameters
      .filter((one) => one.in === where)
      .map(({ name, required = false, description, schema }) =>
        readFields(schema, spec).row(
          name,
          description ? { ...schema, description } : schema,
          required,
        ),
      );
  const json = (content?: Record<string, { schema: Schema }>) => {
    const schema = content?.['application/json']?.schema;
    if (!schema) return [];
    // A reference inside a component starts at the component itself.
    const name = (schema.$ref as string | undefined)?.split('/').at(-1);
    return readFields(name ? spec.components.schemas[name]! : schema, spec).inside();
  };
  return {
    ...(operation.description && { about: operation.description }),
    open: operation.security.length === 0,
    path: place('path'),
    query: place('query'),
    headers: place('header'),
    body: json(operation.requestBody?.content),
    answer: json(operation.responses['2XX']?.content),
    ...(example && { example }),
  };
};

const KINDS: Record<string, Change['kind']> = { feat: 'new', fix: 'fixed' };
/** Reads `feat(trip): add a map (#12)`, one on a line after its day. */
export const readChanges = (log: string): Change[] =>
  log.split('\n').flatMap((line) => {
    const [, day, type, part, text, pull] =
      /^(\S+) (\w+)(?:\(([^)]+)\))?!?: (.+?)(?: \(#(\d+)\))?$/.exec(line) ?? [];
    const kind = KINDS[type ?? ''];
    return day && kind && text
      ? [{ day, kind, part: part ?? '', text, ...(pull && { pull: Number(pull) }) }]
      : [];
  });

/** An index for assistants that read this site, in the form of llmstxt.org. */
const forAssistants = (groups: ApiGroup[], guides: GuideGroup[]) => {
  const source = 'https://raw.githubusercontent.com/Zhangdroid/tupa/main';
  return `# Tupa

> Tupa is open source: one place that a person owns, for all their apps and their AI. They run their own server, which keeps their records and files. Apps and assistants read and write them through one HTTP API or MCP, only as far as the person allows.

Every server describes itself at \`/openapi.json\`. Programs send \`Authorization: Bearer <token>\` and, for a zone other than the personal one, \`X-Zone-Id\`.

## API

- [OpenAPI](https://dev.tupa.one/openapi.json): every request, with its parameters and types
${groups.map(({ slug, name, about }) => `- [${name}](https://dev.tupa.one/api/${slug}): ${about}`).join('\n')}

${guides
  .map(
    ({ title, guides: all }) =>
      `## ${title}\n\n${all.map((guide) => `- [${guide.title}](${source}/${guide.path})`).join('\n')}`,
  )
  .join('\n\n')}
`;
};

/** Runs a server once for a build, and gives the pages what it said. */
export const api = (root: string, guides: () => GuideGroup[]): Plugin => {
  let recorded: Promise<Recorded> | undefined;
  const said = () =>
    (recorded ??= runnerImport<{ record: () => Promise<Recorded> }>(
      fileURLToPath(new URL('./live/record.ts', import.meta.url)),
      { configFile: false, root: fileURLToPath(new URL('..', import.meta.url)) },
    ).then(({ module }) => module.record()));
  const groupsOf = ({ groups }: Recorded): ApiGroup[] =>
    groups.map(({ name, about, guides = [], requests }) => ({
      slug: slugify(name),
      name,
      about,
      guides,
      requests: Object.entries(requests).map(([op, words]) => {
        const summary = typeof words === 'string' ? words : words[0];
        const [method = '', path = ''] = op.split(' ');
        return { slug: slugify(summary), method, path, summary };
      }),
    }));
  const loaded: Record<string, () => Promise<unknown>> = {
    async index() {
      const all = await said();
      return {
        groups: groupsOf(all),
        types: Object.keys(all.types).map((type) => ({ slug: slugify(type), type })),
        values: all.values,
        tools: all.tools.map(({ name, description, annotations }) => ({
          name,
          about: description,
          reads: annotations?.readOnlyHint ?? false,
        })),
      } satisfies Api;
    },
    async tools() {
      const { tools, calls } = await said();
      return Object.fromEntries(
        tools.map(({ name, inputSchema }) => [
          name,
          { takes: readFields(inputSchema).inside(), example: calls[name] },
        ]),
      );
    },
    async types() {
      const { types, records } = await said();
      return Object.fromEntries(
        Object.entries(types).map(([type, schema]) => [
          type,
          { fields: readFields(schema).inside(), example: records[type] },
        ]),
      );
    },
    changes: async () =>
      readChanges(
        execFileSync('git', ['log', '--first-parent', '--date=short', '--format=%cd %s', '-400'], {
          cwd: root,
          encoding: 'utf8',
        }),
      ),
  };
  return {
    name: 'tupa-api',
    resolveId: (id) => (id.startsWith('virtual:api') ? `\0${id}` : undefined),
    async load(id) {
      if (!id.startsWith('\0virtual:api')) return undefined;
      const [, what = 'index', slug] = id.split('/');
      if (what === 'details')
        return `export default {${groupsOf(await said())
          .map(
            (group) =>
              `${JSON.stringify(group.slug)}: () => import('virtual:api/group/${group.slug}')`,
          )
          .join(',')}}`;
      if (what === 'group') {
        const { spec, examples, groups } = await said();
        const group = groups.find(({ name }) => slugify(name) === slug)!;
        const details = Object.keys(group.requests).map((op) => {
          const [method = '', path = ''] = op.split(' ');
          return [op, detailOf(spec.paths[path]![method.toLowerCase()]!, spec, examples[op])];
        });
        return `export default ${JSON.stringify(Object.fromEntries(details))}`;
      }
      return `export default ${JSON.stringify(await loaded[what]!())}`;
    },
    async generateBundle() {
      const all = await said();
      const file = (fileName: string, source: string) =>
        this.emitFile({ type: 'asset', fileName, source });
      file('openapi.json', JSON.stringify(all.spec));
      file('llms.txt', forAssistants(groupsOf(all), guides()));
    },
  };
};
