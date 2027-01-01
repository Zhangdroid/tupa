import { useAccount } from '@tupa/account/react';
import { Icon, type IconName } from '@tupa/controls';
import type { InventoryItem } from '@tupa/schemas/inventory';
import { useEffect, useRef, useState } from 'react';
import { readyPicture, thumbnail } from '../../core/data/files';

/** A small picture of a photo once it is near the screen. Until then, or without one, its icon. */
export const Thumb = ({ item, icon }: { item: InventoryItem; icon: IconName }) => {
  const { account } = useAccount();
  const ref = useRef<HTMLSpanElement>(null);
  const { zoneId, type, payload } = item.record;
  const hash = type === 'tupa.photo' ? (payload.assetId as string) : undefined;
  const key = `${zoneId}/${hash}`;
  const login = account?.client.sessionKey;
  // A return to Photos can paint the previous picture on the first frame.
  // The cache checks the active login before returning any local object URL.
  const [loaded, setLoaded] = useState<
    { login: symbol; key: string; url: string; cached: boolean } | undefined
  >(() => {
    const ready = account && hash && login && readyPicture(account.client, zoneId, hash);
    return ready ? { login, key, url: ready.url, cached: true } : undefined;
  });
  const url = loaded && loaded.login === login && loaded.key === key ? loaded.url : undefined;
  const latest = useRef(item);
  latest.current = item;
  useEffect(() => {
    if (!account || !hash || !login || url) return;
    let current = true;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        seen.disconnect();
        if (login !== account.client.sessionKey) return;
        void thumbnail(account.client, latest.current).then((made) => {
          if (current && made && login === account.client.sessionKey)
            setLoaded({ login, key, url: made.url, cached: false });
        });
      },
      { rootMargin: '300px' },
    );
    seen.observe(ref.current!);
    return () => {
      current = false;
      seen.disconnect();
    };
  }, [account, hash, key, login, url]);
  return (
    <span ref={ref} className="thd-thumb">
      {url ? (
        <img src={url} alt="" data-cached={loaded?.cached || undefined} />
      ) : (
        <Icon name={icon} />
      )}
    </span>
  );
};
