import en, { type Messages } from './messages/en';
import zhHans from './messages/zh-Hans';
import { useLanguage } from './preferences';
import { texts } from './texts';

export type { Messages };

const messages = texts<Messages>(en, zhHans, {
  'zh-Hant': () => import('./messages/zh-Hant'),
  ja: () => import('./messages/ja'),
  ko: () => import('./messages/ko'),
  fr: () => import('./messages/fr'),
  de: () => import('./messages/de'),
  es: () => import('./messages/es'),
});

export const useMessages = () => messages(useLanguage());
