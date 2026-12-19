// The deployment's values, read once from TUPA_* variables at build time, for
// the pages to use as `{site.name}`.

import { pageValues, readSiteConfig } from './site';

export const config = readSiteConfig(process.env);
export const site = pageValues(config);
