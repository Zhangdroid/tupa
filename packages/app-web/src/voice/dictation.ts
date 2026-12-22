// Speech becomes text on this device. Where that cannot work, or not yet, the browser may offer to
// send the voice to its maker instead. That happens only after someone chose it.

type Where = { langs: string[]; processLocally: true };
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  start(): void;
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
    return Speech && { Speech, maker: 'Google' };
  }
  const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  return Speech && navigator.vendor?.startsWith('Apple') ? { Speech, maker: 'Apple' } : undefined;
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

export class Dictation {
  private readonly Speech: Speech;
  private readonly tags: string[];
  private running: Recognition | undefined;
  private state: VoiceState = 'idle';
  /** Answers of an earlier round come late and must not change this one. */
  private round = 0;
  private online = false;

  constructor(
    Speech: unknown,
    language: string,
    private readonly tell: {
      state: (state: VoiceState) => void;
      text: (text: string) => void;
    },
  ) {
    this.Speech = Speech as Speech;
    this.tags = spokenTags(language);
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
    const lang = await this.local(round, !this.online);
    if (round !== this.round) return;
    if (!lang && this.online) return this.startOnline();
    if (!lang) return this.set('missing');
    if (Date.now() - began > soon) return this.set('ready');
    this.listen(lang, true, round);
  }

  /**
   * Lets the maker of the browser listen. Only for someone who chose it. The choice holds until the
   * page is left or the device can do it.
   */
  startOnline() {
    this.online = true;
    this.listen(this.tags[0]!, false, this.begin());
  }

  /** Keeps what was heard. The last words may still change for a moment. */
  stop() {
    if (this.running) this.running.stop();
    else this.cancel();
  }

  cancel() {
    this.begin();
    this.set('idle');
  }

  private begin() {
    this.running?.abort();
    this.running = undefined;
    return ++this.round;
  }

  private set(state: VoiceState) {
    if (state === this.state) return;
    this.state = state;
    this.tell.state(state);
  }

  /** The tag of the language once this device knows it. */
  private async local(round: number, fetch: boolean) {
    const { Speech } = this;
    if (!Speech.available || !Speech.install) return undefined;
    for (const tag of this.tags) {
      const where: Where = { langs: [tag], processLocally: true };
      try {
        const found = await Speech.available(where);
        if (round !== this.round) return undefined;
        if (found === 'available') return tag;
        if (found === 'unavailable') continue;
        if (!fetch) return undefined;
        // Some browsers never answer, and some say yes too early.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<false>((done) => {
          timer = setTimeout(() => done(false), patience);
        });
        const fetched = await Promise.race([Speech.install(where), late]);
        clearTimeout(timer);
        return fetched && (await Speech.available(where)) === 'available' ? tag : undefined;
      } catch {
        // The browser does not let this page fetch it.
      }
    }
    return undefined;
  }

  private listen(lang: string, here: boolean, round: number) {
    const recognition = new this.Speech();
    this.running = recognition;
    let heard = false;
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    if (here) recognition.processLocally = true;
    const open = () => {
      if (round === this.round && this.running) this.set(here ? 'listening' : 'listeningOnline');
    };
    const end = (state: VoiceState) => {
      if (round !== this.round || !this.running) return;
      this.running = undefined;
      this.set(state);
    };
    recognition.addEventListener('audiostart', open);
    recognition.addEventListener('result', (event) => {
      if (round !== this.round) return;
      heard = true;
      open();
      const said = Array.from((event as Heard).results, (result) => result[0]?.transcript ?? '');
      this.tell.text(joined(said.join('')));
    });
    // Chrome does not always send an end after an error.
    recognition.addEventListener('error', (event) => {
      const { error } = event as Event & { error?: string };
      end(heard ? 'idle' : (problems[error ?? ''] ?? 'unheard'));
    });
    recognition.addEventListener('end', () => end('idle'));
    this.set('asking');
    // It goes on waiting, because someone may still allow it.
    setTimeout(() => {
      if (round === this.round && this.state === 'asking') this.set('waiting');
    }, silence);
    try {
      recognition.start();
    } catch {
      end('missing');
    }
  }
}
