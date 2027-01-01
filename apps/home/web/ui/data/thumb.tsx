import { useAccount } from '@tupa/account/react';
import { Icon, type IconName } from '@tupa/controls';
import type { InventoryItem } from '@tupa/schemas/inventory';
import { useEffect, useRef, useState } from 'react';
import { thumbnail } from '../../core/data/files';

/** A small picture of a photo once it is near the screen. Until then, or without one, its icon. */
export const Thumb = ({ item, icon }: { item: InventoryItem; icon: IconName }) => {
  const { account } = useAccount();
  const ref = useRef<HTMLSpanElement>(null);
  const [loaded, setLoaded] = useState<{ login: symbol; key: string; url: string }>();
  const { zoneId, type, payload } = item.record;
  const hash = type === 'tupa.photo' ? (payload.assetId as string) : undefined;
  const key = `${zoneId}/${hash}`;
  const login = account?.client.sessionKey;
  const url = loaded && loaded.login === login && loaded.key === key ? loaded.url : undefined;
  const latest = useRef(item);
  latest.current = item;
  useEffect(() => {
    if (!account || !hash || !login) return;
    let current = true;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        seen.disconnect();
        if (login !== account.client.sessionKey) return;
        void thumbnail(account.client, latest.current).then((made) => {
          if (current && made && login === account.client.sessionKey)
            setLoaded({ login, key, url: made.url });
        });
      },
      { rootMargin: '300px' },
    );
    seen.observe(ref.current!);
    return () => {
      current = false;
      seen.disconnect();
    };
  }, [account, hash, key, login]);
  return (
    <span ref={ref} className="thd-thumb">
      {url ? <img src={url} alt="" /> : <Icon name={icon} />}
    </span>
  );
};
