import allGuides from 'virtual:guides';
import all from 'virtual:repository';
import type { Guide, Repository } from './repository';

/** The features, flows and guides of the commit that this site was built from. */
export const repository = all as Repository;
/** Each guide is fetched when someone opens it. */
export const guides = allGuides as Record<string, () => Promise<{ default: Guide }>>;
