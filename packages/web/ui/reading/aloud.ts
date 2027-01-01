import { known } from './look';

export const rates = [0.8, 1, 1.25, 1.5, 2] as const;
export interface Aloud {
  /** How fast it is read. */
  rate: number;
  /** The name of the voice, or empty for the one that the device prefers. */
  voice: string;
}
export const readAloud = (kept: Partial<Record<keyof Aloud, unknown>>): Aloud => ({
  rate: known(rates, kept.rate, 1),
  voice: typeof kept.voice === 'string' ? kept.voice : '',
});
/** The speed after this one. The last one leads back to the first. */
export const nextRate = (rate: number) =>
  rates[(rates.findIndex((one) => one === rate) + 1) % rates.length]!;

const blocks = 'p, h1, h2, h3, h4, h5, h6, li, div, blockquote, dt, dd, td, th, figcaption, pre';
export interface Sentence {
  /** Letters in the whole text. */
  from: number;
  to: number;
  words: string;
}

/** Voices give up on long sentences, so those are cut where someone would breathe. */
const longest = 160;
function* breaths(words: string) {
  let from = 0;
  while (words.length - from > longest) {
    const probe = words.slice(from, from + longest);
    const at = Math.max(
      ...['，', '、', '；', '：', ', ', '; ', ': '].map((one) => probe.lastIndexOf(one)),
    );
    const cut =
      at > 20 ? at + 1 : probe.lastIndexOf(' ') > 20 ? probe.lastIndexOf(' ') + 1 : longest;
    yield { from, words: words.slice(from, from + cut) };
    from += cut;
  }
  yield { from, words: words.slice(from) };
}

/** Cuts the text of one paragraph into sentences. `start` is its first letter. */
export function sentencesIn(text: string, start: number, language: string): Sentence[] {
  let locale: string | undefined = language || undefined;
  try {
    Intl.getCanonicalLocales(locale);
  } catch {
    locale = undefined;
  }
  const found: Sentence[] = [];
  for (const { segment, index } of new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(
    text,
  ))
    for (const { from, words } of breaths(segment)) {
      // Nobody can say a line of stars.
      if (!/[\p{L}\p{N}]/u.test(words)) continue;
      const at = start + index + from;
      found.push({ from: at, to: at + words.length, words: words.trim() });
    }
  return found;
}

/** What can be read aloud: a book with its sections, or a page that is one. */
export interface Script {
  /** Empty when nobody knows. */
  language: string;
  sections: readonly {
    /** Its first letter in the whole text. */
    start: number;
    make: () => Node;
  }[];
}

/** What there is to say in a section, in order. A title ends where it ends, without a full stop. */
export function sentencesOf({ sections, language }: Script, section: number): Sentence[] {
  const { start, make } = sections[section]!;
  const walker = document.createTreeWalker(make(), NodeFilter.SHOW_TEXT);
  const found: Sentence[] = [];
  let text = '';
  let at = start;
  let block: Element | null | undefined;
  const close = () => {
    found.push(...sentencesIn(text, at, language));
    at += text.length;
    text = '';
  };
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const own = node.parentElement?.closest(blocks);
    if (own !== block) close();
    block = own;
    text += node.data;
  }
  close();
  return found;
}

export type Phase = 'off' | 'on' | 'paused';
interface Told {
  phase: Phase;
  /** What is being said. */
  sentence?: Sentence | undefined;
}

/** The voices of this device for a language. Chrome only knows them a moment after the first question. */
export async function voicesFor(language: string): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in globalThis)) return [];
  const own = () => {
    const [main] = language.toLowerCase().split('-');
    const all = speechSynthesis.getVoices();
    const found = main ? all.filter(({ lang }) => lang.toLowerCase().startsWith(main)) : all;
    // Cantonese reads the same signs with other sounds, so it is there but never the first choice.
    return found.sort((a, b) => Number(/hk|yue/i.test(a.lang)) - Number(/hk|yue/i.test(b.lang)));
  };
  if (own().length || speechSynthesis.getVoices().length) return own();
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 500);
    speechSynthesis.addEventListener(
      'voiceschanged',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
  return own();
}

/**
 * Reads a text aloud with the voice of the device, one sentence after the other. Nothing of it leaves
 * the device, unless the person has chosen a voice that lives elsewhere.
 */
export class Speaker {
  private list: Sentence[] = [];
  private section = 0;
  private at = 0;
  /** Only the newest sentence may go on to the next one. */
  private turn = 0;
  phaseNow: Phase = 'off';

  constructor(
    private readonly script: Script,
    private readonly tell: (told: Told) => void,
    private readonly options: () => { rate: number; voice: string },
    private readonly onFailed: () => void,
  ) {}

  /** `place` is a letter of the text. It begins with the sentence around it. */
  start(place: number) {
    this.section = Math.max(
      0,
      this.script.sections.findLastIndex(({ start }) => start <= place),
    );
    this.list = sentencesOf(this.script, this.section);
    const at = this.list.findIndex(({ to }) => to > place);
    this.at = at < 0 ? this.list.length : at;
    this.phaseNow = 'on';
    this.say();
  }
  pause() {
    this.phaseNow = 'paused';
    this.hush();
    this.tell({ phase: 'paused', sentence: this.list[this.at] });
  }
  /** Begins the sentence again, also after the speed or the voice has changed. */
  resume() {
    if (this.phaseNow === 'off') return;
    this.phaseNow = 'on';
    this.say();
  }
  stop() {
    if (this.phaseNow === 'off') return;
    this.phaseNow = 'off';
    this.hush();
    this.tell({ phase: 'off' });
  }
  private hush() {
    this.turn++;
    speechSynthesis.cancel();
  }

  private say() {
    this.hush();
    while (!this.list[this.at]) {
      if (this.section >= this.script.sections.length - 1) return this.stop();
      this.section++;
      this.at = 0;
      this.list = sentencesOf(this.script, this.section);
    }
    const sentence = this.list[this.at]!;
    const { rate, voice } = this.options();
    const speech = new SpeechSynthesisUtterance(sentence.words);
    speech.rate = rate;
    if (this.script.language) speech.lang = this.script.language;
    const own = speechSynthesis.getVoices().find(({ name }) => name === voice);
    if (own) speech.voice = own;
    const turn = this.turn;
    speech.onend = () => {
      if (turn !== this.turn) return;
      this.at++;
      this.say();
    };
    speech.onerror = () => {
      if (turn !== this.turn) return;
      this.stop();
      this.onFailed();
    };
    this.tell({ phase: 'on', sentence });
    speechSynthesis.speak(speech);
  }
}
