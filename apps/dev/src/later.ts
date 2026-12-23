import { useEffect, useState } from 'react';

/** What a page fetches when it opens. Undefined while it loads, null when it is not there. */
export const useLater = <T>(load: (() => Promise<{ default: T }>) | undefined) => {
  const [found, setFound] = useState<{ load: unknown; value: T | null }>();
  useEffect(() => {
    let current = true;
    const loaded = load?.() ?? Promise.reject(Error('No such page.'));
    loaded.then(
      (module) => current && setFound({ load, value: module.default }),
      () => current && setFound({ load, value: null }),
    );
    return () => {
      current = false;
    };
  }, [load]);
  return found?.load === load ? found?.value : undefined;
};
