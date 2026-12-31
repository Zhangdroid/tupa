import type { Language } from '@tupa/account/languages';
import de from './messages/de';
import en, { type Messages } from './messages/en';
import es from './messages/es';
import fr from './messages/fr';
import ja from './messages/ja';
import ko from './messages/ko';
import zhHans from './messages/zh-Hans';
import zhHant from './messages/zh-Hant';

/** They are short, so all of them come with the page. */
export const messages: Record<Language, Messages> = {
  en,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  ja,
  ko,
  fr,
  de,
  es,
};
