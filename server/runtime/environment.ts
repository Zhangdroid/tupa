import { s3Keys, type StorageEnv } from '../storage/config.ts';
import { worldKeys, type WorldEnv } from '../world/keys.ts';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { shortcuts, type ModelEnv } from '../ai/config.ts';

// Read only application options. Never import shell, package manager or Node flags from a file.
export function environment(file = '.env', shell: NodeJS.ProcessEnv = process.env) {
  const values = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const keys = [
    'TUPA_OBJECTS',
    ...s3Keys,
    'TUPA_VISION_MODEL',
    'TUPA_EMBED_MODEL',
    'TUPA_VECTOR_INDEX_MIB',
    'PORT',
    'CLOUDFLARE_ACCOUNT_ID',
    'TUPA_DATA',
    'TUPA_PEPPER',
    'TUPA_BACKUP_DIR',
    'TUPA_RECOVERY_STATUS',
    'TUPA_BACKUP_CONTROL',
    'TUPA_COPY_TARGETS',
    'TUPA_ORIGIN',
    'TUPA_BOOTSTRAP',
    'TUPA_SANDBOX',
    'TUPA_HOST',
    'TUPA_PLACE',
    'TUPA_SHARE_ORIGIN',
    'TUPA_CONNECT_PAGE',
    'TUPA_GUEST_PORT',
    'TUPA_REGISTRATION',
    'TUPA_EXTENSION',
    'TUPA_AI',
    'TUPA_AI_MODEL',
    'TUPA_CLOUDFLARE_AI',
    'TUPA_CLOUDFLARE_AI_DAILY',
    'TUPA_TIME_ZONE',
    'TUPA_PDF_OCR',
    'TUPA_MEMORY_MODELS',
    'TUPA_MEMORY_REMOTE',
    'TUPA_MEMORY_POLICY',
    'TUPA_MEMORY_TERMS',
    'TUPA_MEMORY_REGIONS',
    ...worldKeys,
    'TUPA_MODELS',
    'TUPA_MODEL_CREDENTIALS',
    ...shortcuts.flatMap((s) => ('key' in s ? [s.key] : [])),
  ];
  const result: NodeJS.ProcessEnv & ModelEnv & StorageEnv & WorldEnv = {};
  for (const k of keys) {
    const value = shell[k] ?? values[k];
    if (value !== undefined) result[k] = value;
  }
  return result;
}
