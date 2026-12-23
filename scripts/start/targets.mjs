import { createSetup } from './registry.mjs';
import { local } from './local.mjs';
import { nas } from './nas.mjs';
import { cloudflare } from './cloudflare.mjs';
import { aws } from './aws.mjs';

// Register trusted deployment adapters here. The menu, option parser and JSON plans share this list.
export const { plan, targets, select } = createSetup([local, nas, cloudflare, aws]);
