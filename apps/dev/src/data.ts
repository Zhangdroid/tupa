import { useEffect, useState } from 'react';
import type { Run, Summary } from './report';

const asked = new Map<string, Promise<unknown>>();
/** What has arrived, so that a page that opens again shows it at once. */
const known = new Map<string, unknown>();
const fetchJson = (path: string) => {
  let answer = asked.get(path);
  if (!answer) {
    answer = fetch(path).then(async (response) => {
      if (!response.ok) throw Error(`${path} answered ${response.status}.`);
      const value: unknown = await response.json();
      known.set(path, value);
      return value;
    });
    asked.set(path, answer);
    // The next visit asks again.
    answer.catch(() => asked.delete(path));
  }
  return answer;
};
/** Undefined while it loads, null when it is not there. */
const useJson = <T>(path: string | undefined) => {
  const [failed, setFailed] = useState<string>();
  const [, setArrived] = useState<string>();
  useEffect(() => {
    if (!path || known.has(path)) return;
    let current = true;
    fetchJson(path).then(
      () => current && setArrived(path),
      () => current && setFailed(path),
    );
    return () => {
      current = false;
    };
  }, [path]);
  if (!path) return undefined;
  return known.has(path) ? (known.get(path) as T) : failed === path ? null : undefined;
};

const INDEX = '/data/index.json';
/** Fetches the list of runs before a page needs it. */
export const runs = () => fetchJson(INDEX);
export const useRuns = () => {
  const index = useJson<{ runs: Summary[] }>(INDEX);
  return index && index.runs;
};
export const useRun = (id: string | undefined) =>
  useJson<Run>(id && `/data/runs/${encodeURIComponent(id)}/run.json`);

export const fileOf = (run: string, file: string) => `/data/runs/${run}/${file}`;
