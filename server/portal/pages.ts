import { random, type Platform } from '../core/platform';
import { portalColors, hitTarget, radius, space, typography } from '@tupa/tokens';
import { labels } from './translations';
import { client } from './client';
import type { CloudApp } from '../api/types';

function palette(scheme: 'light' | 'dark') {
  const { bg, text, accent, border, danger } = portalColors[scheme];
  return `:root{color-scheme:${scheme};--paper:${bg.canvas};--card:${bg.surface};--ink:${text.primary};--dim:${text.secondary};--line:${border.strong};--brand:${accent.solid};--on:${accent.onSolid};--soft:${accent.soft};--error:${danger.solid}}`;
}
const css = `${palette('light')}@media(prefers-color-scheme:dark){${palette('dark')}}
*{box-sizing:border-box}
body{background:var(--paper);color:var(--ink);font:1rem/1.5 system-ui,sans-serif;margin:0;padding:${space.xxl}px ${space.lg}px;overflow-wrap:anywhere}
header,main,aside{max-width:36rem;margin:auto}
header{display:flex;align-items:center;justify-content:space-between;gap:${space.md}px;padding-block:${space.lg}px}
strong{letter-spacing:-.04em;font-size:${typography.title2.fontSize / 16}rem}
header small,p{color:var(--dim)}
section{border:1px solid var(--line);background:var(--card);padding:${space.xl}px;border-radius:${radius.xl}px;margin-bottom:${space.lg}px}
section section{border-radius:${radius.md}px;padding:${space.md}px}
h1,h2,h3,p{margin:0 0 ${space.md}px}
h1{font-size:${typography.title1.fontSize / 16}rem;letter-spacing:-.03em}
h2{font-size:${typography.title3.fontSize / 16}rem}
input,button,select,textarea,a{display:block;border:1px solid var(--line);background:var(--card);color:var(--ink);min-height:${hitTarget}px;font:inherit;width:100%;padding:${space.sm}px ${space.md}px;border-radius:${radius.md}px;margin:${space.xs}px 0 ${space.md}px}
button,a{background:var(--soft);font-weight:bold;cursor:pointer;text-align:center;border:0;text-decoration:none}
button.primary{background:var(--brand);color:var(--on)}
button:disabled{cursor:wait}
input[type=checkbox]{width:auto;display:inline;vertical-align:middle;margin-right:${space.sm}px}
img,textarea{width:100%;border-radius:${radius.md}px}
pre{white-space:pre-wrap;overflow-wrap:anywhere}
aside{color:var(--error);position:sticky;top:0;background:var(--paper)}
`;
export function portal(app: CloudApp, platform: Platform) {
  for (const path of ['/', '/share']) {
    app.get(path, async (c) => {
      const { lang, text } = labels(c.req.header('Accept-Language') ?? '');
      const nonce = random();
      const setup = path === '/' && !(await platform.db.all('SELECT 1 FROM installation')).length;
      c.header(
        'Content-Security-Policy',
        `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
      );
      c.header('X-Frame-Options', 'DENY');
      c.header('Cross-Origin-Opener-Policy', 'same-origin');
      return c.html(
        `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tupa Cloud</title><style nonce="${nonce}">${css}</style></head><body><header><strong>Tupa Cloud</strong><small></small></header><aside role="alert"></aside><main></main><script nonce="${nonce}">"use strict";const t=${JSON.stringify(text)},setup=${setup};${client}</script></body></html>`,
      );
    });
  }
}
