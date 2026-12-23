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
  const isFirst = !workers?.controller;
  let language: string | null = null;
  try {
    language = localStorage.getItem('tupa.language');
  } catch {}
  if (!language || !texts[language]) language = match(navigator.languages);
  if (workers && isFirst) {
    workers.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
    for (const file of [...files, libraries[language]!]) fetch(file).catch(() => {});
  }
  const { title, body } = texts[language]!;
  const note = document.createElement('div');
  note.className = 'ta-demo-welcome';
  note.lang = language;
  // From page to page the server runs already, and nobody has to read this again.
  if (!isFirst) note.dataset.later = '';
  note.innerHTML =
    '<div class="ta-brand"><a><picture><source srcset="/icon-dark.svg" media="(prefers-color-scheme: dark)"><img src="/icon.svg" alt="" width="40" height="40"></picture><span>Tupa<span> Demo</span></span></a></div><div role="status"><p class="t-title"></p><p></p></div>';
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
      if (!page?.innerText.trim() && !document.querySelector('.ta-demo-failed')) return;
      look.disconnect();
      note.dataset.over = '';
      setTimeout(() => note.remove(), 400);
    });
  });
  look.observe(root, { childList: true, subtree: true });
}

/** The server in this browser says which feature was used, only by its name. */
function listen(count: Count) {
  navigator.serviceWorker?.addEventListener('message', ({ data }) => {
    for (const name of (data as { used?: string[] } | null)?.used ?? []) count(name);
  });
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
