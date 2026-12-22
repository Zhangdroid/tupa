import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { Dictation, recognizer, spokenTags, type SpeechBrowser } from './dictation';

type Found = 'unavailable' | 'downloadable' | 'available';

/** Chrome's recognizer, as far as the dictation uses it. `log` holds what the page asked of it. */
function chrome(
  options: {
    found?: Found;
    install?: () => Promise<boolean>;
    error?: string;
    /** Nobody has answered the question for the microphone. */
    silent?: boolean;
  } = {},
) {
  let { found = 'downloadable' } = options;
  const log: string[] = [];
  const all: Fake[] = [];
  class Fake extends EventTarget {
    static available = async ({ langs }: { langs: string[] }) => {
      log.push(`available ${langs}`);
      return found;
    };
    static install = async () => {
      log.push('install');
      const done = await (options.install?.() ?? Promise.resolve(true));
      if (done) found = 'available';
      return done;
    };
    lang = '';
    processLocally = false;
    constructor() {
      super();
      all.push(this);
    }
    start() {
      log.push(`start ${this.lang} ${this.processLocally ? 'here' : 'online'}`);
      if (options.error) this.fail(options.error);
      else if (!options.silent) this.open();
    }
    open() {
      this.dispatchEvent(new Event('audiostart'));
    }
    stop() {
      this.dispatchEvent(new Event('end'));
    }
    abort() {
      this.stop();
    }
    /** Measured in Chrome 159: an error can come without an end. */
    fail(error: string) {
      this.dispatchEvent(Object.assign(new Event('error'), { error }));
    }
    hear(transcript: string) {
      this.dispatchEvent(Object.assign(new Event('result'), { results: [[{ transcript }]] }));
    }
  }
  return { Speech: Fake, log, last: () => all.at(-1)! };
}

function dictate(browser: ReturnType<typeof chrome>, language = 'en-US') {
  const states: string[] = [];
  const texts: string[] = [];
  const dictation = new Dictation(browser.Speech, language, {
    state: (state) => states.push(state),
    text: (text) => texts.push(text),
  });
  return { dictation, states, texts };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

it('says at once that it gets ready, and never that it listens before it does', async () => {
  const browser = chrome({ install: () => new Promise(() => {}) });
  const { dictation, states } = dictate(browser);
  void dictation.start();
  expect(states).toEqual(['fetching']);
  await wait(60_000);
  expect(states).toEqual(['fetching', 'slow']);
  // A browser that never answers gets an end.
  await wait(200_000);
  expect(states).toEqual(['fetching', 'slow', 'missing']);
  expect(browser.log.join()).not.toContain('start');
});

it('listens on this device as soon as the language is there', async () => {
  const browser = chrome();
  const { dictation, states, texts } = dictate(browser);
  void dictation.start();
  await wait();
  expect(browser.log.at(-1)).toBe('start en-US here');
  expect(states).toEqual(['fetching', 'asking', 'listening']);
  browser.last().hear('Dinner at 7');
  dictation.stop();
  expect(texts).toEqual(['Dinner at 7']);
  expect(states.at(-1)).toBe('idle');
});

it('does not start to listen by surprise after a long download', async () => {
  const browser = chrome({
    install: () => new Promise((done) => setTimeout(() => done(true), 30_000)),
  });
  const { dictation, states } = dictate(browser);
  void dictation.start();
  await wait(31_000);
  expect(states).toEqual(['fetching', 'slow', 'ready']);
  void dictation.start();
  await wait();
  expect(states.at(-1)).toBe('listening');
});

it('sends the voice to the maker of the browser only after someone chose it', async () => {
  const browser = chrome({ install: async () => false });
  const { dictation, states } = dictate(browser);
  void dictation.start();
  await wait();
  expect(states).toEqual(['fetching', 'missing']);
  expect(browser.log.join()).not.toContain('online');
  dictation.startOnline();
  expect(browser.log.at(-1)).toBe('start en-US online');
  expect(states.at(-1)).toBe('listeningOnline');
  dictation.stop();
  // The choice holds, without another download.
  void dictation.start();
  await wait();
  expect(browser.log.slice(-2)).toEqual(['available en-US', 'start en-US online']);
});

it.each([
  ['not-allowed', 'refused'],
  ['audio-capture', 'noMicrophone'],
  ['no-speech', 'unheard'],
  ['network', 'offline'],
  ['language-not-supported', 'missing'],
])('explains the error %s', async (error, state) => {
  const { dictation, states } = dictate(chrome({ found: 'available', error }));
  void dictation.start();
  await wait();
  expect(states.at(-1)).toBe(state);
});

it('can be pressed again after an error', async () => {
  const browser = chrome({ found: 'available', error: 'language-not-supported' });
  const { dictation } = dictate(browser);
  void dictation.start();
  await wait();
  void dictation.start();
  await wait();
  expect(browser.log.filter((entry) => entry.startsWith('start'))).toHaveLength(2);
});

it('asks for the microphone, and says where to allow it when nothing comes', async () => {
  const browser = chrome({ found: 'available', silent: true });
  const { dictation, states } = dictate(browser);
  void dictation.start();
  await wait(5000);
  expect(states).toEqual(['fetching', 'asking']);
  await wait(6000);
  expect(states.at(-1)).toBe('waiting');
  browser.last().open();
  expect(states.at(-1)).toBe('listening');
});

it('forgets a download that someone did not wait for', async () => {
  const browser = chrome({
    install: () => new Promise((done) => setTimeout(() => done(true), 1000)),
  });
  const { dictation, states } = dictate(browser);
  void dictation.start();
  await wait(500);
  dictation.startOnline();
  await wait(5000);
  expect(states).toEqual(['fetching', 'asking', 'listeningOnline']);
});

it('takes out the spaces that Chrome puts between Chinese characters', async () => {
  const browser = chrome({ found: 'available' });
  const { dictation, texts } = dictate(browser, 'zh-CN');
  void dictation.start();
  await wait();
  browser.last().hear('明 天 上 午 10 点 参 观 博 物 馆');
  browser.last().hear('Dinner with Mia');
  expect(texts).toEqual(['明天上午10点参观博物馆', 'Dinner with Mia']);
});

it('asks for a language the way recognizers know it', () => {
  expect(spokenTags('en-US-u-fw-mon-hc-h23')).toEqual(['en-US']);
  expect(spokenTags('en-GB')).toEqual(['en-GB', 'en-US']);
  expect(spokenTags('zh-Hans')).toEqual(['zh-CN']);
  expect(spokenTags('zh-Hant')).toEqual(['zh-TW']);
  expect(spokenTags('ja')).toEqual(['ja-JP']);
});

it('offers a microphone only where a recognizer is behind it', () => {
  const { Speech } = chrome();
  const brands = (brand: string) => ({ userAgentData: { brands: [{ brand }] } });
  const at = (browser: object) => recognizer(browser as SpeechBrowser)?.maker;
  expect(at({ SpeechRecognition: Speech, navigator: brands('Google Chrome') })).toBe('Google');
  expect(at({ SpeechRecognition: Speech, navigator: brands('Brave') })).toBeUndefined();
  expect(
    at({ webkitSpeechRecognition: Speech, navigator: { vendor: 'Apple Computer, Inc.' } }),
  ).toBe('Apple');
  expect(
    at({ isSecureContext: false, SpeechRecognition: Speech, navigator: brands('Google Chrome') }),
  ).toBeUndefined();
});
