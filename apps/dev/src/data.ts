import { useEffect, useState } from 'react';
import type { Run, Summary } from './report';

const answers = new Map<string, Promise<unknown>>();
/** Undefined while it loads, null when it is not there. */
const useJson = <T>(path: string | undefined) => {
  const [found, setFound] = useState<{ path: string; value: T | null }>();
  useEffect(() => {
    if (!path) return;
    let current = true;
    let answer = answers.get(path);
    if (!answer) {
      answer = fetch(path).then((response) => {
        if (!response.ok) throw Error(`${path} answered ${response.status}.`);
        return response.json();
      });
      answers.set(path, answer);
      // The next visit asks again.
      answer.catch(() => answers.delete(path));
    }
    answer.then(
      (value) => current && setFound({ path, value: value as T }),
      () => current && setFound({ path, value: null }),
    );
    return () => {
      current = false;
    };
  }, [path]);
  return found && found.path === path ? found.value : undefined;
};

export const useRuns = () => {
  const index = useJson<{ runs: Summary[] }>('/data/index.json');
  return index && index.runs;
};
export const useRun = (id: string | undefined) =>
  useJson<Run>(id && `/data/runs/${encodeURIComponent(id)}/run.json`);

export const fileOf = (run: string, file: string) => `/data/runs/${run}/${file}`;
