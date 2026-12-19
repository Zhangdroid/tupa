// The MCP Apps view shown under an import tool result: a small card with an
// "Open in Tupa" button. It is one self-contained HTML document with no network
// access. It speaks the MCP Apps postMessage protocol directly (initialize,
// tool-result, open-link, size-changed) to stay a few kilobytes.
//
// Data from the tool result is only ever written with textContent.

import { linkBase, type DeploymentConfig } from '@tupa/core';

import { LINK_META_KEY } from '../link-meta';
import { messages } from './messages';

// Hosts may cache the card for an hour or more, so a change that an old copy
// could not handle (new result fields, new messages) needs a new URI.
export const CARD_URI = 'ui://tupa/import-card-v2.html';

/** MCP Apps protocol version the card speaks. */
const APPS_PROTOCOL = '2026-01-26';

const style = /* css */ `
:root {
  color-scheme: light dark;
  --ink: var(--color-text-primary, light-dark(#1d1b19, #f4f1ec));
  --ink-soft: var(--color-text-secondary, light-dark(#6b655d, #aaa39a));
  --paper: var(--color-background-primary, light-dark(#fbfaf7, #1c1b19));
  --line: var(--color-border-secondary, light-dark(#e6e1d8, #34312d));
  --accent: light-dark(#c2410c, #fb923c);
  --accent-ink: light-dark(#ffffff, #1c1b19);
  --radius: var(--border-radius-xl, 20px);
  /* Not the host's --font-sans: the card cannot load the host's web fonts. */
  --font: ui-rounded, -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
}
:root[data-theme='light'] { color-scheme: light; }
:root[data-theme='dark'] { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; background: transparent; }
body {
  padding: var(--inset-top, 0) var(--inset-right, 0) var(--inset-bottom, 0) var(--inset-left, 0);
}
body { font-family: var(--font); color: var(--ink); -webkit-font-smoothing: antialiased; }
.card {
  position: relative;
  overflow: hidden;
  padding: 20px;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background:
    radial-gradient(120% 90% at 100% 0%, color-mix(in oklab, var(--accent) 14%, transparent), transparent 60%),
    var(--paper);
  box-shadow: 0 1px 0 color-mix(in oklab, white 60%, transparent) inset, 0 8px 24px -16px rgb(0 0 0 / 0.35);
}
.eyebrow {
  display: flex; align-items: center; gap: 8px;
  margin: 0 0 10px;
  font-size: 13px; font-weight: 600; letter-spacing: 0.01em;
  color: var(--accent);
}
.eyebrow svg { width: 16px; height: 16px; flex: none; }
h1 {
  margin: 0;
  font-size: 22px; line-height: 1.2; font-weight: 700; letter-spacing: -0.015em;
  font-variation-settings: 'opsz' 28;
  text-wrap: balance; overflow-wrap: anywhere;
}
.dates { margin: 6px 0 0; font-size: 14px; color: var(--ink-soft); font-variant-numeric: tabular-nums; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 0; padding: 0; list-style: none; }
.chips li {
  padding: 4px 10px; border-radius: 999px;
  font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums;
  background: color-mix(in oklab, var(--ink) 6%, transparent);
}
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
.button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 44px; padding: 0 18px;
  border-radius: 999px; border: 0;
  font: inherit; font-size: 15px; font-weight: 600; text-decoration: none;
  cursor: pointer;
  transition: transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1), filter 160ms ease, background-color 160ms ease;
}
.button:active { transform: scale(0.97); }
.button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.primary {
  color: var(--accent-ink);
  background: linear-gradient(180deg, color-mix(in oklab, var(--accent) 88%, white), var(--accent));
  box-shadow: 0 1px 0 rgb(255 255 255 / 0.25) inset, 0 6px 16px -8px var(--accent);
}
.primary:hover { filter: brightness(1.05); }
.primary svg { width: 16px; height: 16px; }
.secondary { color: var(--ink); background: color-mix(in oklab, var(--ink) 7%, transparent); }
.secondary:hover { background: color-mix(in oklab, var(--ink) 11%, transparent); }
.note { margin: 12px 0 0; font-size: 13px; color: var(--ink-soft); }
.link {
  width: 100%; margin-top: 10px; padding: 10px 12px;
  border: 1px solid var(--line); border-radius: 12px;
  font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--ink); background: transparent;
}
[hidden] { display: none !important; }
@media (prefers-reduced-motion: reduce) { .button { transition: none; } .button:active { transform: none; } }
`;

const body = /* html */ `
<main class="card" aria-live="polite">
  <p class="eyebrow">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.5 1.5 6.2V14a.5.5 0 0 0 .5.5h4v-4h4v4h4a.5.5 0 0 0 .5-.5V6.2Z"/></svg>
    <span id="eyebrow"></span>
  </p>
  <h1 id="title"></h1>
  <p class="dates" id="dates" hidden></p>
  <ul class="chips" id="chips"></ul>
  <div class="actions" id="actions" hidden>
    <a class="button primary" id="open" target="_blank" rel="noopener noreferrer">
      <span id="open-label"></span>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M3.5 8h9M8.5 4l4 4-4 4"/></svg>
    </a>
    <button class="button secondary" id="copy" type="button"></button>
  </div>
  <p class="note" id="note" hidden></p>
  <input class="link" id="link" readonly hidden>
</main>
`;

const script = /* js */ `
(() => {
  const MESSAGES = __MESSAGES__;
  const PROTOCOL = __PROTOCOL__;
  const LINK_KEY = __LINK_KEY__;
  const APP = __APP__;
  const LINK_PREFIX = __LINK_PREFIX__;
  const LOCALES = Object.keys(MESSAGES);
  const host = window.parent;
  // ChatGPT also exposes its own bridge; everything below works without it.
  const openai = () => window.openai;
  const $ = (id) => document.getElementById(id);

  let locale = pick((openai() && openai().locale) || navigator.language);
  let result = null;
  let hostCapabilities = null;
  let nextId = 1;
  const pending = new Map();

  function pick(tag) {
    try {
      const l = new Intl.Locale(tag).maximize();
      if (l.language === 'zh') return l.script === 'Hant' ? 'zh-Hant' : 'zh-Hans';
      return LOCALES.includes(l.language) ? l.language : 'en';
    } catch { return 'en'; }
  }
  function t(key) {
    const value = MESSAGES[locale][key];
    return typeof value === 'string' ? value.replace('{app}', APP) : value;
  }
  function plural(key, count) {
    const forms = t(key);
    const form = forms[new Intl.PluralRules(locale).select(count)] || forms.other;
    return form.replace('{count}', new Intl.NumberFormat(locale).format(count));
  }

  function send(message) { host.postMessage(Object.assign({ jsonrpc: '2.0' }, message), '*'); }
  function request(method, params, timeout) {
    const id = nextId++;
    send({ id, method, params });
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      setTimeout(() => { if (pending.delete(id)) reject(new Error('timeout')); }, timeout || 5000);
    });
  }

  window.addEventListener('message', (event) => {
    const m = event.data;
    if (event.source !== host || !m || m.jsonrpc !== '2.0') return;
    if (m.id !== undefined && m.method === undefined) {
      const p = pending.get(m.id);
      if (p) { pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); }
      return;
    }
    if (m.id !== undefined) {
      const known = m.method === 'ping' || m.method === 'ui/resource-teardown';
      send(known ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601, message: 'Method not found' } });
      return;
    }
    if (m.method === 'ui/notifications/tool-result') { result = m.params; render(); }
    if (m.method === 'ui/notifications/host-context-changed') applyContext(m.params);
  });

  function applyContext(context) {
    if (!context) return;
    const root = document.documentElement;
    if (context.theme) root.dataset.theme = context.theme;
    const vars = context.styles && context.styles.variables;
    if (vars) for (const [k, v] of Object.entries(vars)) if (v) root.style.setProperty(k, v);
    const inset = context.safeAreaInsets;
    if (inset) for (const side of ['top', 'right', 'bottom', 'left']) {
      root.style.setProperty('--inset-' + side, (Number(inset[side]) || 0) + 'px');
    }
    if (context.locale) { locale = pick(context.locale); render(); }
  }

  function findLink(r) {
    const meta = r && r._meta && r._meta[LINK_KEY];
    if (typeof meta === 'string') return meta;
    for (const c of (r && r.content) || []) {
      if (c.type !== 'text') continue;
      const start = c.text.indexOf(LINK_PREFIX);
      if (start >= 0) return c.text.slice(start).split(/\\s/)[0];
    }
    return null;
  }

  function formatDates(start, end) {
    const f = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const a = new Date(start + 'T00:00Z');
    const b = new Date((end || start) + 'T00:00Z');
    return f.formatRange ? f.formatRange(a, b) : f.format(a);
  }
  function money(total) {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: total.currency }).format(total.amount);
    } catch { return total.amount + ' ' + total.currency; }
  }

  function render() {
    document.documentElement.lang = locale;
    $('open-label').textContent = t('open');
    $('copy').textContent = t('copy');
    $('link').setAttribute('aria-label', t('linkLabel'));
    const s = (result && result.structuredContent) || {};
    const link = findLink(result);
    const count = typeof s.items === 'number' ? s.items : 0;
    const ideas = typeof s.ideas === 'number' ? s.ideas : 0;
    $('eyebrow').textContent =
      s.type === 'add' ? plural('itemsReady', count)
      : s.type === 'expenses' ? plural('expensesReady', count)
      : t('tripReady');
    $('title').textContent = s.title || (link ? '' : t('waiting'));
    $('title').hidden = !$('title').textContent;
    const dates = s.start ? formatDates(s.start, s.end) : s.type === 'trip' && link ? t('noDates') : '';
    $('dates').textContent = dates;
    $('dates').hidden = !dates;
    const chips = $('chips');
    chips.replaceChildren();
    if (s.type === 'trip') {
      if (typeof s.days === 'number') chips.append(chip(plural('days', s.days)));
      if (count > ideas) chips.append(chip(plural('items', count - ideas)));
    }
    if (s.type !== 'expenses' && ideas > 0) chips.append(chip(plural('ideas', ideas)));
    for (const total of s.totals || []) chips.append(chip(money(total)));
    chips.hidden = !chips.children.length;
    $('actions').hidden = !link;
    if (link) { $('open').href = link; $('link').value = link; }
    $('note').textContent = s.long ? t('longLink') : '';
    $('note').hidden = !s.long;
  }
  function chip(text) { const li = document.createElement('li'); li.textContent = text; return li; }

  function showLink() { $('link').hidden = false; $('link').focus(); $('link').select(); }

  // Hosts that support ui/open-link ask the user first. When the user says
  // no, the answer is an error result: respect it and only show the link.
  function openLink(url) {
    if (hostCapabilities && hostCapabilities.openLinks) {
      request('ui/open-link', { url }, 120000).then(
        (r) => { if (r && r.isError) showLink(); },
        () => showLink(),
      );
      return;
    }
    const bridge = openai();
    if (bridge && typeof bridge.openExternal === 'function') {
      Promise.resolve(bridge.openExternal({ href: url, redirectUrl: false })).catch(showLink);
      return;
    }
    if (!window.open(url, '_blank', 'noopener')) showLink();
  }

  $('open').addEventListener('click', (event) => {
    const url = $('open').href;
    if (!url) return;
    event.preventDefault();
    openLink(url);
  });

  $('copy').addEventListener('click', () => {
    const url = $('link').value;
    const done = () => { $('copy').textContent = t('copied'); setTimeout(() => { $('copy').textContent = t('copy'); }, 2000); };
    const manual = () => { showLink(); $('note').textContent = t('copyFailed'); $('note').hidden = false; };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, manual); else manual();
  });

  let last = '';
  new ResizeObserver(() => {
    const box = document.documentElement.getBoundingClientRect();
    const size = { width: Math.ceil(box.width), height: Math.ceil(box.height) };
    if (size.width + 'x' + size.height === last) return;
    last = size.width + 'x' + size.height;
    send({ method: 'ui/notifications/size-changed', params: size });
    const bridge = openai();
    if (bridge && typeof bridge.notifyIntrinsicHeight === 'function') bridge.notifyIntrinsicHeight(size.height);
  }).observe(document.body);

  const bridge = openai();
  if (bridge && bridge.theme) document.documentElement.dataset.theme = bridge.theme;
  render();
  request('ui/initialize', {
    appInfo: { name: 'tupa-import-card', version: '2.0.0' },
    appCapabilities: { availableDisplayModes: ['inline'] },
    protocolVersion: PROTOCOL,
  }).then((r) => {
    hostCapabilities = (r && r.hostCapabilities) || null;
    applyContext(r && r.hostContext);
    send({ method: 'ui/notifications/initialized', params: {} });
  }, () => {});
})();
`;

/** The card's HTML document for a deployment. */
export const cardHtml = (config: DeploymentConfig): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(config.appName)}</title>
<style>${style}</style>
</head>
<body>
${body}
<script>${script
  .replace('__MESSAGES__', () => scriptJson(messages))
  .replace('__PROTOCOL__', () => JSON.stringify(APPS_PROTOCOL))
  .replace('__LINK_KEY__', () => JSON.stringify(LINK_META_KEY))
  .replace('__APP__', () => scriptJson(config.appName))
  .replace('__LINK_PREFIX__', () => scriptJson(`${linkBase(config)}#`))}</script>
</body>
</html>
`;

/** JSON that is safe inside a <script> element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
