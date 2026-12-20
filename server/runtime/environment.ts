import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { shortcuts, type ModelEnv } from '../ai/config.ts';

// Read only application options. Never import shell, package manager or Node flags from a file.
export function environment(file = '.env', shell: NodeJS.ProcessEnv = process.env) {
  const values = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const keys = [
    'PORT',
    'CLOUDFLARE_ACCOUNT_ID',
    'TUPA_DATA',
    'TUPA_ORIGIN',
    'TUPA_BOOTSTRAP',
    'TUPA_HOST',
    'TUPA_SHARE_ORIGIN',
    'TUPA_GUEST_PORT',
    'TUPA_REGISTRATION',
    'TUPA_EXTENSION',
    'TUPA_AI',
    'TUPA_AI_MODEL',
    'TUPA_MODELS',
    'TUPA_MODEL_CREDENTIALS',
    ...shortcuts.flatMap((s) => ('key' in s ? [s.key] : [])),
  ];
  const result: NodeJS.ProcessEnv & ModelEnv = {};
  for (const k of keys) {
    const value = shell[k] ?? values[k];
    if (value !== undefined) result[k] = value;
  }
  return result;
}
