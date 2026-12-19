// Strings for the /i page. English is the source; like the Trip app, the other
// locales fall back to it until they are translated. `{app}` is the brand
// (Tupa) and `{tripApp}` the app's name (Tupa Trip), so a self-hosted build
// can rename both.

import {
  format,
  matchLocale,
  type Catalog,
  type Locale,
  type Params,
  type Translation,
} from '@tupa/i18n';

export const en = {
  'page.title': 'Open in {tripApp}',
  'trip.eyebrow': 'New trip',
  'trip.noDates': 'No dates yet',
  'add.eyebrow': 'From your assistant',
  'add.title': { one: 'One thing to add', other: '{count} things to add' },
  'expenses.title': { one: 'One expense to add', other: '{count} expenses to add' },
  'for.trip': 'For {trip}',
  'facts.label': 'In this link',
  'fact.days': 'Days with stops',
  'fact.plans': 'Stops',
  'fact.ideas': 'Ideas',
  'fact.travelers': 'Travelers',
  'fact.total': 'Total',
  'list.label': 'First items',
  'row.idea': 'Idea, no day yet',
  more: { one: 'And one more.', other: 'And {count} more.' },
  'open.button': 'Open in {tripApp}',
  'open.scheme': 'Already have {tripApp}? Open it directly.',
  'open.ios':
    'If {tripApp} is on this iPhone, links like this one open it directly. If this page opened instead, tap “Open it directly” below.',
  'open.android': '{tripApp} is coming to iPhone first. Open this link on an iPhone to add it.',
  'open.other': 'Open this link on your iPhone to add it to {tripApp}.',
  'install.soon': '{tripApp} is coming soon to the App Store.',
  'install.store': 'Don’t have {tripApp} yet? Get it on the App Store.',
  'copy.button': 'Copy link',
  'copy.done': 'Link copied.',
  'copy.failed': 'The link couldn’t be copied. Copy it from the address bar instead.',
  'privacy.note':
    'This preview was made in your browser. What the link holds stays in the link and is never sent to {app}.',
  'empty.title': 'Import from an assistant',
  'empty.body':
    'This link has nothing to import. When you ask Claude or ChatGPT to add a trip to {app}, it gives you a link that opens here.',
  'empty.docs': 'See how the connector works.',
  'error.title': 'This link can’t be opened',
  'error.malformed': 'The link is incomplete or damaged. Ask the assistant to make it again.',
  'error.tooLarge':
    'The link holds more than {app} can import at once. Ask the assistant to split it into smaller parts.',
  'error.version':
    'This link was made for a newer version of {tripApp}. Update the app, then open the link again.',
  'error.invalid': 'The link has details {app} can’t read. Ask the assistant to make it again.',
} as const satisfies Catalog;

export type Key = keyof typeof en;

const zhHans: Translation<typeof en> = {
  'page.title': '在 {tripApp} 中打开',
  'trip.eyebrow': '新旅行',
  'trip.noDates': '还没定日期',
  'add.eyebrow': '来自你的助手',
  'add.title': { other: '要添加 {count} 项' },
  'expenses.title': { other: '要添加 {count} 笔花销' },
  'for.trip': '添加到“{trip}”',
  'facts.label': '链接里有',
  'fact.days': '有安排的天数',
  'fact.plans': '安排',
  'fact.ideas': '想去',
  'fact.travelers': '同行的人',
  'fact.total': '合计',
  'list.label': '前几项',
  'row.idea': '想去，还没定哪天',
  more: { other: '还有 {count} 项。' },
  'open.button': '在 {tripApp} 中打开',
  'open.scheme': '已经装了 {tripApp}？直接打开。',
  'open.ios':
    '如果这台 iPhone 上装了 {tripApp}，这类链接会直接打开它。如果打开的是这个网页，请点下面的“直接打开”。',
  'open.android': '{tripApp} 会先在 iPhone 上推出。请在 iPhone 上打开这个链接来添加。',
  'open.other': '请在 iPhone 上打开这个链接，把它添加到 {tripApp}。',
  'install.soon': '{tripApp} 即将登陆 App Store。',
  'install.store': '还没有 {tripApp}？去 App Store 下载。',
  'copy.button': '复制链接',
  'copy.done': '链接已复制。',
  'copy.failed': '没能复制链接。请从地址栏复制。',
  'privacy.note': '这个预览是在你的浏览器里生成的。链接里的内容只在链接里，不会发送给 {app}。',
  'empty.title': '从 AI 助手导入',
  'empty.body':
    '这个链接里没有可导入的内容。让 Claude 或 ChatGPT 把行程添加到 {app} 时，它会给你一个在这里打开的链接。',
  'empty.docs': '了解连接器怎么用。',
  'error.title': '无法打开这个链接',
  'error.malformed': '链接不完整或已损坏。请让助手重新生成。',
  'error.tooLarge': '链接里的内容太多，无法一次导入。请让助手拆成几部分。',
  'error.version': '这个链接需要更新版本的 {tripApp}。请先更新应用，再打开链接。',
  'error.invalid': '链接里有 {app} 读不懂的内容。请让助手重新生成。',
};

const catalogs: Partial<Record<Locale, Translation<typeof en>>> = { en, 'zh-Hans': zhHans };

export interface Messages {
  locale: Locale;
  t: (key: Key, params?: Params) => string;
}

/** Messages for the first of the reader's languages that Tupa supports. */
export function messagesFor(languages: readonly string[], base: Params = {}): Messages {
  // The first language Tupa supports; matchLocale gives English for the rest.
  const supported = languages.find(
    (tag) => matchLocale(tag) !== 'en' || tag.toLowerCase().startsWith('en'),
  );
  const locale = matchLocale(supported ?? 'en');
  const catalog = catalogs[locale] ?? en;
  return {
    locale,
    t: (key, params = {}) => format(locale, catalog[key], { ...base, ...params }),
  };
}
