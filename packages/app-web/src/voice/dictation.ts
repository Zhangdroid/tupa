import { Listener, warm, spoken, type Ear, type Spoken } from '@tupa/spoken-language';
import type { Microphone } from './microphone';

// Speech becomes text on this device. Where that cannot work, or not yet, the browser may offer to
// send the voice to its maker instead. That happens only after someone chose it.

type Where = { langs: string[]; processLocally: true };
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  /** Only Chrome takes a track. Safari listens to the microphone by itself. */
  start(track?: MediaStreamTrack): void;
  stop(): void;
  abort(): void;
}
interface Speech {
  new (): Recognition;
  available?(where: Where): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  install?(where: Where): Promise<boolean>;
}
type Heard = Event & { results: ArrayLike<ArrayLike<{ transcript: string }>> };

/** What the dictation needs from a browser. */
export interface SpeechBrowser {
  isSecureContext?: boolean;
  SpeechRecognition?: Speech;
  webkitSpeechRecognition?: Speech;
  navigator: { vendor?: string; userAgentData?: { brands: { brand: string }[] } };
}

export type VoiceState =
  | 'idle'
  /** The words of the language are on their way. */
  | 'fetching'
  /** They still are. In Chrome this can take minutes, and it does not say how far it is. */
  | 'slow'
  /** They arrived so late that listening at once would surprise. */
  | 'ready'
  /** The browser has not given out the microphone yet. It may be asking right now. */
  | 'asking'
  /** It still has not. It says nothing when the system keeps the microphone from it. */
  | 'waiting'
  /** The voice stays on this device. */
  | 'listening'
  /** The voice goes to the maker of the browser. */
  | 'listeningOnline'
  /** Nobody speaks any more, and the last words are still being read. */
  | 'finishing'
  | 'unheard'
  /** The browser or the system does not let the page use the microphone. */
  | 'refused'
  | 'noMicrophone'
  /** This device cannot do it. */
  | 'missing'
  | 'offline';

/** Someone who waited longer than this may be doing something else by now. */
const soon = 20_000;
const slow = 12_000;
const patience = 180_000;
const silence = 10_000;
const brief = 1200;

const problems: Record<string, VoiceState> = {
  'not-allowed': 'refused',
  'service-not-allowed': 'refused',
  'audio-capture': 'noMicrophone',
  'language-not-supported': 'missing',
  network: 'offline',
};

/** The recognizer of this browser, and who gets the voice when it does not stay on the device. */
export function recognizer(browser = globalThis as unknown as SpeechBrowser) {
  if (browser.isSecureContext === false) return undefined;
  const { navigator } = browser;
  // Other browsers built on Chromium have the name but not the recognizer, and the page crashes.
  if (navigator.userAgentData?.brands.some(({ brand }) => brand === 'Google Chrome')) {
    const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    return Speech && { Speech, maker: 'Google', tracks: true };
  }
  const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  return Speech && navigator.vendor?.startsWith('Apple')
    ? { Speech, maker: 'Apple', tracks: false }
    : undefined;
}

/** Recognizers know a language only with a region, such as 'en-US', and no further wishes. */
export function spokenTags(language: string) {
  const { language: base, region, script } = new Intl.Locale(language).maximize();
  const usual = new Intl.Locale(script && base === 'zh' ? `${base}-${script}` : base!).maximize();
  return [...new Set([`${base}-${region}`, `${base}-${usual.region}`])];
}

/** Until a sentence ends, Chrome puts a space after every Chinese or Japanese character. */
const joined = (text: string) =>
  text
    .replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]) +/gu, '')
    .replace(/ +(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu, '')
    .trim();

/** The language of a tag such as 'zh-Hant-TW', if Tupa knows it. */
export const spokenOf = (tag: string) =>
  spoken.find((one) => one === new Intl.Locale(tag).language);

/** One recognizer that listens for one language. */
interface Run {
  recognition: Recognition;
  text: string;
  /** Says when it has heard everything, if it hears what was said before it started. */
  over: Promise<void> | undefined;
  ended: PromiseWithResolvers<void>;
}

/** So many languages are heard at once. Each takes some work, and a person rarely uses more. */
const most = 3;

export interface Tell {
  state: (state: VoiceState) => void;
  text: (text: string) => void;
  /** The language that the voice seems to speak. `missing` when the browser has yet to fetch it. */
  language?: (language: Spoken, missing: boolean) => void;
}

/**
 * Nobody says beforehand which language they will speak. So this listens for their likely languages
 * at once, a small model tells which one it is, and only that text is shown. For any other
 * language a recognizer starts late and hears everything from the beginning.
 */
export class Dictation {
  private readonly Speech: Speech;
  private runs = new Map<Spoken, Run>();
  private microphone: Microphone | undefined;
  private listener: Listener | undefined;
  private state: VoiceState = 'idle';
  /** Answers of an earlier round come late and must not change this one. */
  private round = 0;
  private online = false;
  private language: Spoken;
  /** Someone chose the language by hand. */
  private fixed = false;
  private shown = '';
  /** Until the model has said something, the text may be in the wrong language. */
  private settled = false;
  /** Where this device knows a language, and as what. */
  private readonly known = new Map<Spoken, string>();
  private readonly fetching = new Map<Spoken, Promise<string | undefined>>();

  /** `tags` are the languages of this person, the likeliest first. */
  constructor(
    Speech: unknown,
    private readonly tags: readonly string[],
    private readonly tell: Tell,
    /** Without it the browser listens by itself, for one language at a time. */
    private readonly open?: (onPiece: (piece: Float32Array) => void) => Promise<Microphone>,
    private readonly ear?: Ear,
  ) {
    this.Speech = Speech as Speech;
    this.language = this.usual()[0] ?? 'en';
  }

  /** Listens on this device. The first time, the browser has to fetch the language. */
  async start() {
    const round = this.begin();
    // Said first, so a press always shows something while the browser looks and fetches.
    this.set('fetching');
    const began = Date.now();
    setTimeout(() => {
      if (round === this.round && this.state === 'fetching') this.set('slow');
    }, slow);
    const likely = this.fixed ? [this.language] : this.likely();
    const found = await Promise.all(likely.map((one) => this.here(one)));
    if (round !== this.round) return;
    const ready = likely.filter((_, index) => found[index]).slice(0, this.open ? most : 1);
    const absent = likely.find((_, index) => !found[index]);
    if (!ready.length && this.online) return this.listen([likely[0]!], false, round);
    // A press lets the browser fetch one language, so the likeliest one comes now.
    const fetched = absent && !this.online ? this.fetch(absent) : undefined;
    if (!ready.length) {
      if (!(await fetched)) return round === this.round ? this.set('missing') : undefined;
      if (round !== this.round) return;
      if (Date.now() - began > soon) return this.set('ready');
      ready.push(absent!);
    } else {
      void fetched?.then((came) => {
        if (came && round === this.round && this.language === absent) void this.follow(round);
      });
    }
    return this.listen(ready, true, round);
  }

  /**
   * Lets the maker of the browser listen. Only for someone who chose it. The choice holds until the
   * page is left or the device can do it.
   */
  startOnline() {
    this.online = true;
    return this.listen([this.fixed ? this.language : this.likely()[0]!], false, this.begin());
  }

  /** Someone says by hand which language they speak. What was already said is read again. */
  choose(language: Spoken) {
    this.fixed = this.settled = true;
    this.language = language;
    if (this.microphone) void this.follow(this.round);
    else this.tell.language?.(language, false);
    // This one hears nothing twice, so it starts over.
    if (!this.open && this.runs.size) void (this.online ? this.startOnline() : this.start());
  }

  /** Keeps what was heard. The last words may still change for a moment. */
  stop() {
    if (this.runs.size && this.state !== 'asking' && this.state !== 'waiting') void this.finish();
    else this.cancel();
  }

  cancel() {
    this.begin();
    this.set('idle');
  }

  private usual() {
    return [...new Set(this.tags.map(spokenOf).filter((one) => one !== undefined))];
  }
  private likely() {
    return [...new Set([this.language, ...this.usual()])];
  }
  private tagsOf(language: Spoken) {
    return spokenTags(this.tags.find((tag) => spokenOf(tag) === language) ?? language);
  }

  private begin() {
    const { runs, microphone } = this;
    this.runs = new Map();
    this.microphone = this.listener = undefined;
    for (const { recognition } of runs.values()) recognition.abort();
    microphone?.close();
    this.shown = '';
    this.settled = this.fixed || !this.open;
    return ++this.round;
  }

  private set(state: VoiceState) {
    if (state === this.state) return;
    this.state = state;
    this.tell.state(state);
  }

  /** The tag of a language that this device knows. */
  private async here(language: Spoken) {
    const { Speech } = this;
    if (!Speech.available || !Speech.install) return undefined;
    for (const tag of this.tagsOf(language)) {
      try {
        const where: Where = { langs: [tag], processLocally: true };
        if ((await Speech.available(where)) === 'available') {
          this.known.set(language, tag);
          return tag;
        }
      } catch {
        // The browser does not let this page ask.
      }
    }
    return undefined;
  }

  private fetch(language: Spoken) {
    const going =
      this.fetching.get(language) ??
      this.install(language).finally(() => this.fetching.delete(language));
    this.fetching.set(language, going);
    return going;
  }

  private async install(language: Spoken) {
    const { Speech } = this;
    if (!Speech.available || !Speech.install) return undefined;
    for (const tag of this.tagsOf(language)) {
      const where: Where = { langs: [tag], processLocally: true };
      try {
        if ((await Speech.available(where)) === 'unavailable') continue;
        // Some browsers never answer, and some say yes too early.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<false>((done) => {
          timer = setTimeout(() => done(false), patience);
        });
        const fetched = await Promise.race([Speech.install(where), late]);
        clearTimeout(timer);
        return fetched ? await this.here(language) : undefined;
      } catch {
        // The browser fetches one language for each press, and this page had its turn.
      }
    }
    return undefined;
  }

  private async listen(languages: Spoken[], here: boolean, round: number) {
    if (!languages.includes(this.language)) this.language = languages[0]!;
    this.set('asking');
    // It goes on waiting, because someone may still allow it.
    setTimeout(() => {
      if (round === this.round && this.state === 'asking') this.set('waiting');
    }, silence);
    if (this.open) {
      try {
        const listener = new Listener(
          this.usual(),
          ({ language }) => {
            if (round !== this.round || this.fixed) return;
            this.settled = true;
            if (language === this.language) return this.show();
            this.language = language;
            void this.follow(round);
          },
          this.ear,
        );
        const microphone = await this.open((piece) => listener.hear(piece));
        if (round !== this.round) return microphone.close();
        this.microphone = microphone;
        this.listener = listener;
        if (!this.ear) warm().catch(() => {});
      } catch (error) {
        if (round !== this.round) return;
        const { name } = error as Error;
        return this.end(name === 'NotAllowedError' ? 'refused' : 'noMicrophone');
      }
    }
    for (const language of languages) this.run(language, here, round);
    this.tell.language?.(this.language, false);
  }

  /** Shows the text of the language that is spoken, and listens for it if nobody does yet. */
  private async follow(round: number) {
    const { language } = this;
    if (!this.runs.has(language)) {
      const able = this.online || (await this.here(language)) || (await this.fetch(language));
      if (round !== this.round || language !== this.language || this.runs.has(language)) return;
      if (!able) return this.tell.language?.(language, true);
      // Those who heard the wrong language make room.
      for (const [other, { recognition }] of this.runs) {
        if (this.runs.size < most && !this.online) break;
        this.runs.delete(other);
        recognition.abort();
      }
      this.run(language, !this.online, round, true);
    }
    this.tell.language?.(language, false);
    this.show();
  }

  private show() {
    if (!this.settled) return;
    const text = this.runs.get(this.language)?.text ?? '';
    if (text === this.shown) return;
    this.shown = text;
    this.tell.text(text);
  }

  private run(language: Spoken, here: boolean, round: number, again = false) {
    const recognition = new this.Speech();
    const replay = again ? this.microphone?.again() : undefined;
    const run: Run = {
      recognition,
      text: '',
      over: replay?.over,
      ended: Promise.withResolvers<void>(),
    };
    const mine = () => round === this.round && this.runs.get(language) === run;
    this.runs.set(language, run);
    recognition.lang = (here && this.known.get(language)) || this.tagsOf(language)[0]!;
    recognition.continuous = true;
    recognition.interimResults = true;
    if (here) recognition.processLocally = true;
    const opened = () => {
      if (mine() && this.state !== 'finishing') this.set(here ? 'listening' : 'listeningOnline');
    };
    const end = (state: VoiceState) => {
      run.ended.resolve();
      if (!mine()) return;
      // Another language goes on without this one.
      if (language !== this.language && this.runs.size > 1) return void this.runs.delete(language);
      if (this.state !== 'finishing') this.end(state);
    };
    recognition.addEventListener('audiostart', opened);
    recognition.addEventListener('result', (event) => {
      if (!mine()) return;
      opened();
      const said = Array.from((event as Heard).results, (result) => result[0]?.transcript ?? '');
      run.text = joined(said.join(''));
      // A slow device or connection still shows something soon.
      if (!this.settled)
        setTimeout(() => {
          if (round !== this.round || this.settled) return;
          this.settled = true;
          this.show();
        }, brief);
      if (language === this.language) this.show();
    });
    // Chrome does not always send an end after an error.
    recognition.addEventListener('error', (event) => {
      const { error } = event as Event & { error?: string };
      end(run.text ? 'idle' : (problems[error ?? ''] ?? 'unheard'));
    });
    recognition.addEventListener('end', () => end('idle'));
    try {
      const track = replay?.track ?? this.microphone?.live();
      if (track) recognition.start(track);
      else recognition.start();
    } catch {
      end('missing');
    }
  }

  private async finish() {
    const { round, listener } = this;
    if (this.state === 'finishing') return this.cancel();
    this.set('finishing');
    this.microphone?.rest();
    // All that was said counts more than its beginning.
    const decision = await listener?.finish();
    if (round !== this.round) return;
    this.settled = true;
    this.show();
    if (decision && !this.fixed && decision.language !== this.language) {
      this.language = decision.language;
      await this.follow(round);
      if (round !== this.round) return;
    }
    const run = this.runs.get(this.language);
    await run?.over;
    run?.recognition.stop();
    await Promise.race([run?.ended.promise, new Promise((done) => setTimeout(done, 3000))]);
    if (round === this.round) this.end('idle');
  }

  private end(state: VoiceState) {
    // The next time they may speak another language again.
    if (this.open) this.fixed = false;
    this.begin();
    this.set(state);
  }
}
