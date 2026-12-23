/** The order of the docs. Each name is a file in `en` and in `zh`, and an address under /docs. */
export const GROUPS = [
  {
    id: 'start',
    icon: 'key',
    title: { en: 'Start', zh: '开始' },
    pages: ['what', 'install', 'first-steps', 'cost'],
  },
  {
    id: 'everyday',
    icon: 'suitcase',
    title: { en: 'Everyday use', zh: '日常使用' },
    pages: ['trip', 'data', 'sharing'],
  },
  {
    id: 'ai',
    icon: 'assistant',
    title: { en: 'With AI', zh: '配合 AI' },
    pages: ['ai', 'assistant', 'trip-connector'],
  },
  {
    id: 'care',
    icon: 'server',
    title: { en: 'Look after it', zh: '维护' },
    pages: ['backup', 'problems'],
  },
  {
    id: 'build',
    icon: 'arch',
    title: { en: 'Build on it', zh: '开发' },
    pages: ['build', 'developers'],
  },
] as const;

export type DocName = 'index' | (typeof GROUPS)[number]['pages'][number];
export const DOC_NAMES: DocName[] = ['index', ...GROUPS.flatMap(({ pages }) => pages)];

/**
 * The guide of the Trip connector stood at /docs before. Assistants list that address, and links to
 * its parts are in use.
 */
export const MOVED = [
  'how',
  'claude',
  'chatgpt',
  'gemini',
  'prompts',
  'tools',
  'limits-of-use',
  'limits',
  'privacy',
];
