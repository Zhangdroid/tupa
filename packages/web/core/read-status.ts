import { useCallback, useState } from 'react';

/** Keep the recovery action in place while a retry is in flight. A different
 * login or question must never inherit a failed attempt. */
export function useReadStatus(key: string, login?: symbol) {
  const [turn, setTurn] = useState(0);
  const [failure, setFailure] = useState<{
    login: symbol | undefined;
    key: string;
    turn: number;
  }>();
  const failed = !!failure && failure.login === login && failure.key === key;
  const retrying = failed && failure.turn !== turn;
  const retry = useCallback(() => setTurn(turn + 1), [turn]);
  const settle = useCallback(
    (error: boolean) => {
      setFailure(error ? { login, key, turn } : undefined);
    },
    [login, key, turn],
  );
  return { failed, retrying, retry, turn, settle };
}
