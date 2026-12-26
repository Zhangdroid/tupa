import type { Language } from '@tupa/account/languages';
import type en from '@tupa/messages/assistant/en';
import type shared from '@tupa/messages/en';

/** The texts as they are written. The iPhone apps read the same files. */
type Written = (typeof en)['assistant'];
/** What every microphone says. */
type Voice = (typeof shared)['voice'];

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));

/** The same texts, with a function for each that needs a value. */
export const assistantTexts = (
  { assistant: words }: { assistant: Written },
  { voice }: { voice: Voice },
) => {
  const { agree, ideas, tiers } = words;
  return {
    ...words,
    open: words.title,
    voice: (key: Exclude<keyof Voice, 'state' | 'phone'>, values: Record<string, string> = {}) =>
      fill(voice[key], values),
    voiceIs: (state: keyof Voice['state'], maker = '') => fill(voice.state[state], { maker }),
    ideas: { trip: Object.values(ideas.trip), other: Object.values(ideas.other) },
    seconds: (count: number) => fill(words.seconds, { count }),
    renews: (time: string) => fill(words.renews, { time }),
    more: (count: number) => fill(words.more, { count }),
    openApp: (name: string) => fill(words.openApp, { name }),
    on: (model: string, host: string) => fill(words.on, { model, host }),
    onServer: (company: string) => fill(words.onServer, { company }),
    offered: (company: string) => fill(words.offered, { company }),
    agree: (company: string) => ({
      ...agree,
      title: fill(agree.title, { company }),
      intro: fill(agree.intro, { company }),
      what: Object.values(agree.what),
      terms: fill(agree.terms, { company }),
    }),
    goesTo: (company: string, host: string) => fill(words.goesTo, { company, host }),
    chosenByTupa: (model: string) => fill(words.chosenByTupa, { model }),
    tiers: {
      quick: [tiers.quick.name, tiers.quick.hint] as const,
      daily: [tiers.daily.name, tiers.daily.hint] as const,
      deep: [tiers.deep.name, tiers.deep.hint] as const,
    },
  };
};
export type AssistantMessages = ReturnType<typeof assistantTexts>;

const files: Record<
  Language,
  () => Promise<[assistant: { assistant: Written }, shared: { voice: Voice }]>
> = {
  en: () => Promise.all([import('@tupa/messages/assistant/en'), import('@tupa/messages/en')]),
  'zh-Hans': () =>
    Promise.all([import('@tupa/messages/assistant/zh-Hans'), import('@tupa/messages/zh-Hans')]),
  'zh-Hant': () =>
    Promise.all([import('@tupa/messages/assistant/zh-Hant'), import('@tupa/messages/zh-Hant')]),
  ja: () => Promise.all([import('@tupa/messages/assistant/ja'), import('@tupa/messages/ja')]),
  ko: () => Promise.all([import('@tupa/messages/assistant/ko'), import('@tupa/messages/ko')]),
  fr: () => Promise.all([import('@tupa/messages/assistant/fr'), import('@tupa/messages/fr')]),
  de: () => Promise.all([import('@tupa/messages/assistant/de'), import('@tupa/messages/de')]),
  es: () => Promise.all([import('@tupa/messages/assistant/es'), import('@tupa/messages/es')]),
};
export const loadAssistantMessages = async (language: Language) =>
  assistantTexts(...(await files[language]()));
