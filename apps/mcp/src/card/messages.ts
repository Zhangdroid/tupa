// Strings for the import card. The card runs inside the assistant's page, so it
// cannot load the app's i18n package; it picks a locale from the host instead.
// `{count}` is replaced with a number formatted for the locale, and `{app}`
// with the app name from the deployment config. Plural forms
// follow Intl.PluralRules categories; `other` is always required.

export const LOCALES = ['en', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'fr', 'de', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

type Plural = { one?: string; other: string };

export interface CardMessages {
  tripReady: string;
  itemsReady: Plural;
  expensesReady: Plural;
  days: Plural;
  items: Plural;
  ideas: Plural;
  noDates: string;
  open: string;
  copy: string;
  copied: string;
  copyFailed: string;
  linkLabel: string;
  longLink: string;
  waiting: string;
}

export const messages: Record<Locale, CardMessages> = {
  en: {
    tripReady: 'Trip ready to import',
    itemsReady: { one: '{count} item ready to add', other: '{count} items ready to add' },
    expensesReady: {
      one: '{count} expense ready to add',
      other: '{count} expenses ready to add',
    },
    days: { one: '{count} day', other: '{count} days' },
    items: { one: '{count} item', other: '{count} items' },
    ideas: { one: '{count} idea', other: '{count} ideas' },
    noDates: 'Dates not set yet',
    open: 'Open in {app}',
    copy: 'Copy link',
    copied: 'Link copied',
    copyFailed: 'Select the link and copy it.',
    linkLabel: 'Import link',
    longLink: 'This link is long. If it does not open, copy it instead.',
    waiting: 'Preparing your import…',
  },
  'zh-Hans': {
    tripReady: '行程已可导入',
    itemsReady: { other: '{count} 项内容可添加' },
    expensesReady: { other: '{count} 笔支出可添加' },
    days: { other: '{count} 天' },
    items: { other: '{count} 项' },
    ideas: { other: '{count} 个想法' },
    noDates: '日期未定',
    open: '在 {app} 中打开',
    copy: '复制链接',
    copied: '已复制链接',
    copyFailed: '请选中链接后复制。',
    linkLabel: '导入链接',
    longLink: '链接较长。如果无法打开，请复制链接。',
    waiting: '正在准备导入…',
  },
  'zh-Hant': {
    tripReady: '行程已可匯入',
    itemsReady: { other: '{count} 個項目可新增' },
    expensesReady: { other: '{count} 筆支出可新增' },
    days: { other: '{count} 天' },
    items: { other: '{count} 個項目' },
    ideas: { other: '{count} 個想法' },
    noDates: '日期未定',
    open: '在 {app} 中開啟',
    copy: '複製連結',
    copied: '已複製連結',
    copyFailed: '請選取連結後複製。',
    linkLabel: '匯入連結',
    longLink: '連結較長。如果無法開啟，請複製連結。',
    waiting: '正在準備匯入…',
  },
  ja: {
    tripReady: '旅程をインポートできます',
    itemsReady: { other: '{count}件を追加できます' },
    expensesReady: { other: '{count}件の支出を追加できます' },
    days: { other: '{count}日間' },
    items: { other: '{count}件' },
    ideas: { other: 'アイデア{count}件' },
    noDates: '日程未定',
    open: '{app}で開く',
    copy: 'リンクをコピー',
    copied: 'リンクをコピーしました',
    copyFailed: 'リンクを選択してコピーしてください。',
    linkLabel: 'インポート用リンク',
    longLink: 'リンクが長いため、開けない場合はコピーしてください。',
    waiting: 'インポートを準備しています…',
  },
  ko: {
    tripReady: '여행을 가져올 준비가 됐어요',
    itemsReady: { other: '항목 {count}개를 추가할 수 있어요' },
    expensesReady: { other: '지출 {count}건을 추가할 수 있어요' },
    days: { other: '{count}일' },
    items: { other: '항목 {count}개' },
    ideas: { other: '아이디어 {count}개' },
    noDates: '날짜 미정',
    open: '{app}에서 열기',
    copy: '링크 복사',
    copied: '링크를 복사했어요',
    copyFailed: '링크를 선택해서 복사해 주세요.',
    linkLabel: '가져오기 링크',
    longLink: '링크가 길어요. 열리지 않으면 복사해 주세요.',
    waiting: '가져오기를 준비하고 있어요…',
  },
  fr: {
    tripReady: 'Voyage prêt à importer',
    itemsReady: {
      one: '{count} élément prêt à ajouter',
      other: '{count} éléments prêts à ajouter',
    },
    expensesReady: {
      one: '{count} dépense prête à ajouter',
      other: '{count} dépenses prêtes à ajouter',
    },
    days: { one: '{count} jour', other: '{count} jours' },
    items: { one: '{count} élément', other: '{count} éléments' },
    ideas: { one: '{count} idée', other: '{count} idées' },
    noDates: 'Dates à définir',
    open: 'Ouvrir dans {app}',
    copy: 'Copier le lien',
    copied: 'Lien copié',
    copyFailed: 'Sélectionnez le lien et copiez-le.',
    linkLabel: 'Lien d’import',
    longLink: 'Ce lien est long. S’il ne s’ouvre pas, copiez-le.',
    waiting: 'Préparation de l’import…',
  },
  de: {
    tripReady: 'Reise bereit zum Import',
    itemsReady: {
      one: '{count} Eintrag bereit zum Hinzufügen',
      other: '{count} Einträge bereit zum Hinzufügen',
    },
    expensesReady: {
      one: '{count} Ausgabe bereit zum Hinzufügen',
      other: '{count} Ausgaben bereit zum Hinzufügen',
    },
    days: { one: '{count} Tag', other: '{count} Tage' },
    items: { one: '{count} Eintrag', other: '{count} Einträge' },
    ideas: { one: '{count} Idee', other: '{count} Ideen' },
    noDates: 'Daten noch offen',
    open: 'In {app} öffnen',
    copy: 'Link kopieren',
    copied: 'Link kopiert',
    copyFailed: 'Markiere den Link und kopiere ihn.',
    linkLabel: 'Import-Link',
    longLink: 'Dieser Link ist lang. Wenn er sich nicht öffnet, kopiere ihn.',
    waiting: 'Import wird vorbereitet …',
  },
  es: {
    tripReady: 'Viaje listo para importar',
    itemsReady: {
      one: '{count} elemento listo para añadir',
      other: '{count} elementos listos para añadir',
    },
    expensesReady: {
      one: '{count} gasto listo para añadir',
      other: '{count} gastos listos para añadir',
    },
    days: { one: '{count} día', other: '{count} días' },
    items: { one: '{count} elemento', other: '{count} elementos' },
    ideas: { one: '{count} idea', other: '{count} ideas' },
    noDates: 'Fechas por decidir',
    open: 'Abrir en {app}',
    copy: 'Copiar enlace',
    copied: 'Enlace copiado',
    copyFailed: 'Selecciona el enlace y cópialo.',
    linkLabel: 'Enlace de importación',
    longLink: 'Este enlace es largo. Si no se abre, cópialo.',
    waiting: 'Preparando la importación…',
  },
};

/** Maps a BCP 47 tag such as `zh-TW` or `pt-BR` to a supported locale. */
export function pickLocale(tag: string | undefined): Locale {
  if (!tag) return 'en';
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag).maximize();
  } catch {
    return 'en';
  }
  if (locale.language === 'zh') return locale.script === 'Hant' ? 'zh-Hant' : 'zh-Hans';
  return (LOCALES as readonly string[]).includes(locale.language)
    ? (locale.language as Locale)
    : 'en';
}
