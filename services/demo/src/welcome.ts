import { demoMessages } from '@tupa/account/demo/messages';
import { languages, matchLanguage } from '@tupa/account/languages';
import { type Count, COUNTS, SITES, startCounting } from '@tupa/counts';

/*
 * What a visitor reads while the server starts in their browser for the first time. It stands in the
 * HTML of every page, so it is there before any code of the app. The same lines start the server at
 * once, instead of after the code of the app.
 */

interface Welcome {
  texts: Record<string, { title: string; body: string }>;
  /** Asked for early, because the server waits for them. */
  files: string[];
  /** The library for each language. */
  libraries: Record<string, string>;
}

/** Runs in the head of the page, so it may use nothing from outside. */
function show({ texts, files, libraries }: Welcome, match: typeof matchLanguage) {
  const root = document.documentElement;
  const workers = navigator.serviceWorker;
  /** Where a browser has no service workers, or refuses one, the page has the server in a worker. */
  const standIn = () => {
    globalThis.tupaDemoServer ??= new Worker('/sw.js');
  };
  let isFirst = !workers?.controller;
  let language: string | null = null;
  try {
    language = localStorage.getItem('tupa.language');
  } catch {}
  if (!language || !texts[language]) language = match(navigator.languages);
  if (isFirst) {
    if (workers) workers.register('/sw.js', { updateViaCache: 'none' }).catch(standIn);
    else standIn();
    try {
      // Such a worker starts again on each page, but its files are in the cache by then.
      isFirst = !sessionStorage.getItem('tupa.demo');
      sessionStorage.setItem('tupa.demo', '1');
    } catch {}
    for (const file of [...files, libraries[language]!]) fetch(file).catch(() => {});
  }
  const { title, body } = texts[language]!;
  const note = document.createElement('div');
  note.className = 'ta-demo-welcome';
  note.lang = language;
  // From page to page the server runs already, and nobody has to read this again.
  if (!isFirst) note.dataset.later = '';
  // The mark of the app that is on its way. Only the main app has one for the night.
  const icon = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '/icon.svg';
  const night =
    icon === '/icon.svg'
      ? '<source srcset="/icon-dark.svg" media="(prefers-color-scheme: dark)">'
      : '';
  note.innerHTML =
    `<div class="ta-brand"><a><picture>${night}<img src="${icon}" alt="" width="40" height="40"></picture><span>` +
    'Tupa<span> Demo</span></span></a></div><div role="status"><p class="t-title"></p><p></p></div>';
  const [first, second] = note.querySelectorAll('[role] p');
  first!.textContent = title;
  second!.textContent = body;
  root.append(note);
  let waits = false;
  const look = new MutationObserver(() => {
    if (waits) return;
    waits = true;
    requestAnimationFrame(() => {
      waits = false;
      const page = document.querySelector<HTMLElement>('.t-main');
      const hasFailed = document.querySelector('.ta-demo-failed');
      if (!page?.innerText.trim() && !hasFailed) return;
      look.disconnect();
      // No page will come, so the logo stays above the words that say why.
      if (hasFailed) return void (note.dataset.failed = '');
      note.dataset.over = '';
      setTimeout(() => note.remove(), 400);
    });
  });
  look.observe(root, { childList: true, subtree: true });
}

/** The server in this browser says which feature was used, only by its name. */
function listen(count: Count) {
  const hear = ({ data }: MessageEvent<{ used?: string[] } | null>) => {
    for (const name of data?.used ?? []) count(name);
  };
  globalThis.tupaDemoServer?.addEventListener('message', hear);
  navigator.serviceWorker?.addEventListener('message', hear);
  navigator.serviceWorker?.startMessages();
}

export const welcomeScript = (files: string[], libraries: Record<string, string>) => {
  const texts = Object.fromEntries(
    languages.map((language) => {
      const { title, body } = demoMessages(language);
      return [language, { title, body }];
    }),
  );
  const words = JSON.stringify({ texts, files, libraries } satisfies Welcome);
  const counting = `(${listen})((${startCounting})(${JSON.stringify(COUNTS)},${JSON.stringify(SITES)}))`;
  return `(()=>{const languages=${JSON.stringify(languages)};${matchLanguage};(${show})(${words},matchLanguage);${counting}})()`;
};
