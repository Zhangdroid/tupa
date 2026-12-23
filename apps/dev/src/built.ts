import index from 'virtual:api';
import allDetails from 'virtual:api/details';
import allGuides from 'virtual:guides';
import all from 'virtual:repository';
import type { Api, Change, Field, RequestDetail, ToolDetail } from './api';
import type { Example } from './live/record';
import type { Guide, Repository } from './repository';

type Later<T> = () => Promise<{ default: T }>;

/** The features, flows and guides of the commit that this site was built from. */
export const repository = all as Repository;
/** Each guide is fetched when someone opens it. */
export const guides = allGuides as Record<string, Later<Guide>>;
export const api = index as Api;
/** Parameters, answers and examples, by group and then by request. */
export const details = allDetails as Record<string, Later<Record<string, RequestDetail>>>;
export const recordTypes = (() => import('virtual:api/types')) as Later<
  Record<string, { fields: Field[]; example?: Example }>
>;
export const tools = (() => import('virtual:api/tools')) as Later<Record<string, ToolDetail>>;
export const changes = (() => import('virtual:api/changes')) as Later<Change[]>;
