import { useRouter } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { useAppName } from '@tupa/app-web/session';
import { useRecords } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { useClient } from '@tupa/app-web/world/client';
import { Button } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { keep, removePage } from '../core/actions';
import { addressesIn, cleanAddress, nameOf } from '../core/address';
import { readPages } from '../core/model';
import { hostOf } from '../core/page/article';
import { takeHtml } from '../core/page/gather';
import { useChanges } from './changes';

const slot = 'tupa.clip.button';
/** Only the button of this browser knows it, so another site cannot put a page here unasked. */
function buttonKey() {
  let key = localStorage.getItem(slot);
  if (!key) {
    key = crypto.randomUUID();
    localStorage.setItem(slot, key);
  }
  return key;
}

/** Runs on the site that someone looks at, so it is as small as it can be and changes nothing. */
export const bookmarklet = () => {
  const target = JSON.stringify(location.origin);
  const page = JSON.stringify(`${location.origin}/clip/save#${buttonKey()}&`);
  return `javascript:${encodeURIComponent(
    `(()=>{const u=location.href,w=open(${page}+encodeURIComponent(u)+'&'+encodeURIComponent(document.title.slice(0,300)),'tupa-clip','width=440,height=520');` +
      `addEventListener('message',e=>{if(e.source===w&&e.origin===${target}&&e.data==='clip')` +
      `w.postMessage({clip:u,html:document.documentElement.outerHTML},${target})})})()`,
  )}`;
};

/** What arrives here: from the button, or from the list of apps that a phone shares with. */
function arrived() {
  const { hash, search } = location;
  const [key = '', address = '', name = ''] = hash.slice(1).split('&');
  const shared = new URLSearchParams(search);
  const text = ['url', 'text', 'title'].map((name) => shared.get(name) ?? '').join('\n');
  const plain = (value: string) => {
    try {
      return decodeURIComponent(value);
    } catch {
      // Someone has changed it by hand.
      return '';
    }
  };
  return {
    url: cleanAddress(plain(address)) ?? addressesIn(text)[0],
    title: (plain(name) || (shared.get('title') ?? '')).trim().slice(0, 300),
    isOwn: key !== '' && key === localStorage.getItem(slot),
  };
}

type Step = 'ask' | 'busy' | 'kept' | 'whole' | 'known' | 'nothing';
export function SavePage() {
  const t = useTranslations('save');
  const router = useRouter();
  const store = useRecords();
  const client = useClient();
  const { failed } = useChanges();
  const [{ url, title, isOwn }] = useState(arrived);
  const [step, setStep] = useState<Step>(!url ? 'nothing' : isOwn ? 'busy' : 'ask');
  const [id, setId] = useState<string>();
  const html = useRef<Promise<string | undefined>>(undefined);

  // The page that opened this one hands over its text. Some sites do not let the two talk.
  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener || !url) return;
    const wish = Promise.withResolvers<string | undefined>();
    html.current = wish.promise;
    const take = ({ source, data }: MessageEvent) => {
      if (source !== opener || typeof data?.html !== 'string' || typeof data.clip !== 'string')
        return;
      // It speaks for the address that it was opened with, and for no other.
      wish.resolve(
        cleanAddress(data.clip) === url && data.html.length < 2e7 ? data.html : undefined,
      );
    };
    addEventListener('message', take);
    opener.postMessage('clip', '*');
    const timer = setTimeout(() => wish.resolve(undefined), 2500);
    return () => {
      removeEventListener('message', take);
      clearTimeout(timer);
    };
  }, [url]);

  const begun = useRef(false);
  const save = async () => {
    try {
      const text = await html.current;
      const { added, known } = await keep(store, [url!], today(), title);
      const own = added[0] ?? known[0]!.id;
      const page = readPages(store.getSnapshot().records).find(({ id }) => id === own)!;
      setId(own);
      const isNew = Boolean(text && (await takeHtml(store, client, page, text)));
      setStep(added.length ? 'kept' : isNew ? 'whole' : 'known');
      // Whoever pressed the button wants to go on where they were.
      if ((added.length || isNew) && window.opener) {
        await store.sync().catch(() => {});
        setTimeout(() => window.close(), 1400);
      }
    } catch (error) {
      failed(error);
      begun.current = false;
      setStep('ask');
    }
  };
  useEffect(() => {
    if (step !== 'busy' || begun.current) return;
    begun.current = true;
    void save();
  });
  const home = () => void router.navigate({ to: '/', search: {}, replace: true });
  const leave = () => (window.opener ? window.close() : home());
  const undo = async () => {
    const page = readPages(store.getSnapshot().records).find((page) => page.id === id);
    if (page) await removePage(store, page);
    leave();
  };
  const open = () =>
    void router.navigate({ to: '/$pageId', params: { pageId: id! }, replace: true });
  const name = useAppName();
  return (
    <div className="a-home cl-save">
      <div className="a-main" data-page>
        <h1>
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="40" height="40" />
          <span>
            <b>Tupa</b> {name}
          </span>
        </h1>
        <div className="cl-save-card" aria-live="polite" aria-busy={step === 'busy' || undefined}>
          <h2 className="t-title">{t(step)}</h2>
          {url && (
            <p>
              <b>{title || nameOf(url)}</b>
              <span>{hostOf(url)}</span>
            </p>
          )}
          <div>
            {(step === 'ask' || step === 'busy') && (
              <>
                <Button
                  variant="primary"
                  disabled={step === 'busy'}
                  onClick={() => setStep('busy')}
                >
                  {t('keep')}
                </Button>
                <Button disabled={step === 'busy'} onClick={leave}>
                  {t('leave')}
                </Button>
              </>
            )}
            {step === 'kept' && <Button onClick={() => void undo()}>{t('undo')}</Button>}
            {(step === 'known' || step === 'whole') && (
              <Button variant="primary" onClick={open}>
                {t('open')}
              </Button>
            )}
            {(step === 'kept' || step === 'nothing') && (
              <Button variant="primary" onClick={home}>
                {t('home')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
