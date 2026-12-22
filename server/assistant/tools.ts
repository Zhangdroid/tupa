import type { Platform, Principal } from '../core/platform';
import { memoryTools } from '../tools/memory';
import type { Tool } from './run';

export const assistantTools = (platform: Platform, p: Principal): readonly Tool[] =>
  memoryTools(platform, p);

export async function changeSetLines(
  _platform: Platform,
  _p: Principal,
  _ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  return new Map();
}
