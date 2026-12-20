import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { capabilityTask } from '../ai/capabilities';
import type { Extensions } from '../core/extensions';

export function portable(
  extension: Extensions = { version: 1 },
  embed?: string,
  vision?: string,
): Extensions {
  const ocr = capabilityTask(
    'ocr',
    ({ data }, ctx) =>
      new Promise((resolve, reject) => {
        const child = execFile(
          process.execPath,
          [fileURLToPath(new URL('./ocr.cjs', import.meta.url))],
          {
            timeout: 18000,
            killSignal: 'SIGKILL',
            maxBuffer: 256 * 1024,
            signal: ctx.signal,
          },
          (error, output) => {
            try {
              if (error) throw error;
              resolve(JSON.parse(output));
            } catch {
              reject(Error('local_ocr_failed'));
            }
          },
        );
        child.stdin?.on('error', () => {});
        child.stdin?.end(Buffer.from(data, 'base64'));
      }),
  );
  return {
    ...extension,
    models: [
      ...(extension.models ?? []),
      { version: 1, id: 'tesseract', transport: 'in-process', tasks: [ocr] },
    ],
    profiles: [
      ...(extension.profiles ?? []),
      ...(vision
        ? [
            {
              version: 1 as const,
              id: 'local-vision',
              model: vision,
              protocol: 'vision-chat',
              endpoint: 'http://127.0.0.1:11434/v1/chat/completions',
              tasks: ['vision'],
            },
          ]
        : []),
      { version: 1, id: 'ocr', model: 'eng-chi-sim-v1', protocol: 'tesseract', tasks: ['ocr'] },
      ...(embed
        ? [
            {
              version: 1 as const,
              id: 'local-embed',
              model: embed,
              protocol: 'embeddings',
              endpoint: 'http://127.0.0.1:11434/api/embed',
              tasks: ['embed'],
            },
          ]
        : []),
    ],
  };
}
