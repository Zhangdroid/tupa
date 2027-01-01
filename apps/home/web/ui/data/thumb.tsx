import { useAccount } from '@tupa/account/react';
import { Icon, type IconName } from '@tupa/controls';
import type { InventoryItem } from '@tupa/schemas/inventory';
import { useEffect, useRef, useState } from 'react';
import { thumbnail } from '../../core/data/files';

/** A small picture of a photo once it is near the screen. Until then, or without one, its icon. */
export const Thumb = ({ item, icon }: { item: InventoryItem; icon: IconName }) => {
  const { account } = useAccount();
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string>();
  const { zoneId, type, payload } = item.record;
  const hash = type === 'tupa.photo' ? (payload.assetId as string) : undefined;
  const latest = useRef(item);
  latest.current = item;
  useEffect(() => {
    if (!account || !hash) return;
    let current = true;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        seen.disconnect();
        void thumbnail(account.client, latest.current).then((made) => current && setUrl(made?.url));
      },
      { rootMargin: '300px' },
    );
    seen.observe(ref.current!);
    return () => {
      current = false;
      seen.disconnect();
    };
  }, [account, hash, zoneId]);
  return (
    <span ref={ref} className="thd-thumb">
      {url ? <img src={url} alt="" /> : <Icon name={icon} />}
    </span>
  );
};
