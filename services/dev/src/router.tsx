import {
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { App, Lost, useShown } from './App';
import { api, changes, details, guides, recordTypes, tools as allTools } from './built';
import { runs } from './data';
import { Changes } from './pages/changes';
import { Coverage } from './pages/coverage';
import { Features } from './pages/features';
import { Flow } from './pages/flow';
import { GuidePage, Guides, GuidesFrame } from './pages/guides';
import { Home, TASKS } from './pages/home';
import { Parts } from './pages/kit';
import { Quality } from './pages/quality';
import { ApiFrame, GroupPage, Reference, RequestPage, TypePage, Types } from './pages/reference';
import { RunPage, Runs } from './pages/runs';
import { Screens } from './pages/screens';
import { Start } from './pages/start';
import { ToolPage, ToolsPage } from './pages/tools';
import { groupTools } from './tools';
import { arrive, leave } from './travel';

const root = createRootRoute({
  component: App,
  notFoundComponent: Lost,
  async beforeLoad({ location, preload }) {
    if (!preload) await leave(shown(), location.pathname);
  },
});
const shown = () => router.state.matches.at(-1)?.pathname ?? location.pathname;

/** Fails as a missing page does, not as a broken one. */
const need = <T,>(found: T | undefined): T => {
  if (found === undefined) throw notFound();
  return found;
};
const load = async <T,>(later: (() => Promise<{ default: T }>) | undefined) =>
  (await need(later)()).default;

/* ---------- pages on their own ---------- */
const plain = createRoute({
  getParentRoute: () => root,
  id: 'plain',
  component: () => (
    <div data-area data-view>
      <Outlet />
    </div>
  ),
});
const home = createRoute({
  getParentRoute: () => plain,
  path: '/',
  // What the first screen shows is fetched before it opens, so nothing in it jumps.
  loader: async () => {
    const [latest, ...examples] = await Promise.all([
      load(changes),
      ...Object.values(TASKS).map(
        async ([group, op]) => (await load(details[group]))[op]!.example!,
      ),
    ]);
    return { latest, examples };
  },
  component: () => <Home {...home.useLoaderData()} />,
});
const start = createRoute({ getParentRoute: () => plain, path: '/start', component: Start });
const changed = createRoute({
  getParentRoute: () => plain,
  path: '/changes',
  loader: () => load(changes),
  component: () => <Changes all={changed.useLoaderData()} />,
});

/* ---------- the API ---------- */
const apiFrame = createRoute({
  getParentRoute: () => root,
  id: 'reference',
  component: () => (
    <ApiFrame path={useShown()}>
      <Outlet />
    </ApiFrame>
  ),
});
const reference = createRoute({
  getParentRoute: () => apiFrame,
  path: '/api',
  component: Reference,
});
const groupOf = (slug: string) => need(api.groups.find((group) => group.slug === slug));
const group = createRoute({
  getParentRoute: () => apiFrame,
  path: '/api/$group',
  beforeLoad: ({ params }) => void groupOf(params.group),
  loader: ({ params }) => groupOf(params.group),
  component: () => <GroupPage group={group.useLoaderData()} />,
});
const request = createRoute({
  getParentRoute: () => apiFrame,
  path: '/api/$group/$request',
  loader: async ({ params }) => {
    const group = groupOf(params.group);
    const request = need(group.requests.find(({ slug }) => slug === params.request));
    const all = await load(details[group.slug]);
    return { group, request, detail: all[`${request.method} ${request.path}`]! };
  },
  component: () => {
    const found = request.useLoaderData();
    return <RequestPage key={found.request.method + found.request.path} {...found} />;
  },
});
const tools = createRoute({
  getParentRoute: () => apiFrame,
  path: '/tools',
  // Each tool had a place on this page before it got a page of its own.
  beforeLoad: ({ location }) => {
    if (api.tools.some(({ name }) => name === location.hash))
      throw redirect({ to: '/tools/$tool', params: { tool: location.hash }, replace: true });
  },
  loader: () => load(allTools),
  component: () => <ToolsPage details={tools.useLoaderData()} />,
});
const tool = createRoute({
  getParentRoute: () => apiFrame,
  path: '/tools/$tool',
  loader: async ({ params }) => {
    const group = need(
      groupTools(api.tools).find(({ tools }) => tools.some(({ name }) => name === params.tool)),
    );
    return {
      group,
      tool: group.tools.find(({ name }) => name === params.tool)!,
      detail: (await load(allTools))[params.tool]!,
    };
  },
  component: () => {
    const found = tool.useLoaderData();
    return <ToolPage key={found.tool.name} {...found} />;
  },
});
const types = createRoute({ getParentRoute: () => apiFrame, path: '/types', component: Types });
const type = createRoute({
  getParentRoute: () => apiFrame,
  path: '/types/$type',
  loader: async ({ params }) => {
    const { type } = need(api.types.find(({ slug }) => slug === params.type));
    const { fields, example } = (await load(recordTypes))[type]!;
    return { type, fields, example };
  },
  component: () => {
    const found = type.useLoaderData();
    return <TypePage key={found.type} {...found} />;
  },
});

/* ---------- the guides ---------- */
const guidesFrame = createRoute({
  getParentRoute: () => root,
  id: 'guides-frame',
  component: () => (
    <GuidesFrame path={useShown()}>
      <Outlet />
    </GuidesFrame>
  ),
});
const allGuides = createRoute({
  getParentRoute: () => guidesFrame,
  path: '/guides/',
  component: Guides,
});
const guide = createRoute({
  getParentRoute: () => guidesFrame,
  path: '/guides/$',
  beforeLoad: ({ params }) => void need(guides[params._splat!]),
  loader: async ({ params }) => ({
    slug: params._splat!,
    guide: await load(guides[params._splat!]),
  }),
  component: () => {
    const found = guide.useLoaderData();
    return <GuidePage key={found.slug} {...found} />;
  },
});

/* ---------- quality ---------- */
const qualityFrame = createRoute({
  getParentRoute: () => root,
  id: 'quality-frame',
  // Results may be slow to come. Then the page opens without them and says so.
  loader: () =>
    Promise.race([runs().catch(() => {}), new Promise((done) => setTimeout(done, 600))]),
  component: () => (
    <div data-area>
      <Parts path={useShown()} />
      <div data-view>
        <Outlet />
      </div>
    </div>
  ),
});
const inQuality = { getParentRoute: () => qualityFrame } as const;
const quality = createRoute({ ...inQuality, path: '/quality', component: Quality });
const features = createRoute({ ...inQuality, path: '/features/', component: Features });
const flow = createRoute({
  ...inQuality,
  path: '/features/$',
  component: () => {
    const { _splat: id = '' } = flow.useParams();
    return <Flow key={id} id={id} />;
  },
});
const screens = createRoute({ ...inQuality, path: '/screens', component: Screens });
const coverage = createRoute({ ...inQuality, path: '/coverage', component: Coverage });
const allRuns = createRoute({ ...inQuality, path: '/runs', component: Runs });
const run = createRoute({
  ...inQuality,
  path: '/runs/$id',
  component: () => {
    const { id } = run.useParams();
    return <RunPage key={id} id={id} />;
  },
});

export const router = createRouter({
  routeTree: root.addChildren([
    plain.addChildren([home, start, changed]),
    apiFrame.addChildren([reference, group, request, tools, tool, types, type]),
    guidesFrame.addChildren([allGuides, guide]),
    qualityFrame.addChildren([quality, features, flow, screens, coverage, allRuns, run]),
  ]),
  scrollRestoration: true,
  // Nothing that was fetched changes before the next build.
  defaultStaleTime: Infinity,
  defaultPreloadStaleTime: Infinity,
  // The old page waits, pale, until the new one is there.
  defaultPendingMs: Infinity,
});
// A change that ends on the page where it began, such as two quick clicks, draws nothing new.
router.subscribe('onResolved', () => arrive(shown()));
