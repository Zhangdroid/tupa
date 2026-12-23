import { statfs } from 'node:fs/promises';
import type { Host } from '../core/platform';

/** A server on a machine of its own. `TUPA_PLACE` names the kind of place, such as `aws`. */
export function machine(root: string, place = 'local'): Host {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(place)) throw Error('invalid_place');
  return {
    place,
    async disk() {
      const { bavail, blocks, bsize } = await statfs(root);
      return { free: bavail * bsize, total: blocks * bsize };
    },
  };
}
