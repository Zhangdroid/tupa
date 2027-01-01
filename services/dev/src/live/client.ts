import { api } from '../built';
import type { Example } from './record';
import type { Answer } from './samples';

/** The server of this page. It starts with the first request, and ends with the page. */
let started: Promise<Awaited<ReturnType<typeof start>>> | undefined;
const start = async () => {
  const [{ openWorld }, { send }] = await Promise.all([import('./world'), import('./samples')]);
  return { world: await openWorld(), send };
};
const running = () =>
  (started ??= start().catch((error: unknown) => {
    // The next request tries again.
    started = undefined;
    throw error;
  }));

/** Forgets every change. */
export const startOver = () => {
  started = undefined;
};

export const request = async (example: Example): Promise<Answer & { took: number }> => {
  const { world, send } = await running();
  // The page was built with the IDs of another library, so they become those of this one.
  const here = (text: string) =>
    Object.entries(api.values).reduce(
      (all, [name, value]) =>
        all.replaceAll(value, world.values[name as keyof typeof world.values]),
      text,
    );
  const from = performance.now();
  const answer = await send(
    world,
    { ...example, path: here(example.path), ...(example.body && { body: here(example.body) }) },
    example.as,
  );
  return { ...answer, took: Math.max(1, Math.round(performance.now() - from)) };
};
