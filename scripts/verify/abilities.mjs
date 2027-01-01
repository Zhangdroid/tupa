// What an app can ask of a browser or a phone, and stand-ins for what a test browser lacks. A
// feature hides itself where its ability is missing, so without these no check would ever see it.

/** The words in the source of an app that mean it uses an ability. */
export const abilities = {
  microphone: /useDictation|SpeechRecognition|getUserMedia/,
  clipboard: /clipboard\.(write|read)/,
  share: /navigator\.share\(/,
  files: /type="file"|OwnPhoto|PhotoChoice/,
  location: /geolocation\./,
  notifications: /Notification\.requestPermission/,
};

/**
 * Runs in the page before the app. `launchApp: arguments` changes `tupaStandIns`:
 *   hear  what the person says into the microphone
 *   speaks  its language, such as `zh`: a recognizer for another one hears nonsense
 *   voice  a recording that the microphone gives, such as `zh`, so that the real model listens to it
 *   microphone  `allow`, `deny`, or nothing while the person has not answered the question
 *   notifications  `allow`, or anything else to refuse when the app asks
 *   reads  what a model of the server finds in a line, as JSON. It takes 1.5 s
 *   breaks  the button after which the app fails, with a word of the person in the error
 *   aloud  the language of a voice that reads, such as `en`. It says nothing, at the usual speed
 *   speech  the words of the language: `ready`, `download` (takes 6 s), `stuck` or `missing`
 */
export function standIns() {
  const given = { speech: 'download', hear: '' };
  const asked = [];
  Object.assign(window, { tupaStandIns: given, tupaAsked: asked });
  const note = (ability) => {
    asked.push(ability);
    void window.tupaUsed?.(ability);
  };
  const watch = (owner, name, ability) => {
    const original = owner?.[name];
    if (!original) return;
    owner[name] = function (...args) {
      note(ability);
      return original.apply(this, args);
    };
  };
  watch(window.Clipboard?.prototype, 'writeText', 'clipboard');
  watch(window.Geolocation?.prototype, 'getCurrentPosition', 'location');
  // Without a window the browser refuses before anyone could answer.
  window.Notification = class extends EventTarget {
    static permission = 'default';
    static async requestPermission() {
      note('notifications');
      return (this.permission = given.notifications === 'allow' ? 'granted' : 'denied');
    }
    close() {}
  };
  // What the person says comes from `hear`.
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      async getUserMedia() {
        note('microphone');
        if (given.microphone === 'deny') throw new DOMException('', 'NotAllowedError');
        // Nothing more comes while the question of the browser is open.
        if (given.microphone !== 'allow') await new Promise(() => {});
        const context = new AudioContext();
        const out = context.createMediaStreamDestination();
        if (given.voice) {
          const file = await (await fetch(given.voice)).arrayBuffer();
          const source = context.createBufferSource();
          source.buffer = await context.decodeAudioData(file);
          source.connect(out);
          source.start();
        }
        return out.stream;
      },
    },
  });
  addEventListener(
    'click',
    ({ target }) => target instanceof HTMLInputElement && target.type === 'file' && note('files'),
    true,
  );
  addEventListener(
    'click',
    ({ target }) => {
      if (!given.breaks || target.closest?.('button')?.textContent.trim() !== given.breaks) return;
      Intl.DateTimeFormat = function () {
        throw new TypeError("Cannot read properties of undefined (reading 'Mia')");
      };
    },
    true,
  );
  // What is not part of the page is heard nowhere else: the link of a download, and the input of a
  // button that asks for files.
  const { click } = HTMLElement.prototype;
  HTMLElement.prototype.click = function () {
    if (this instanceof HTMLAnchorElement && this.download) note('download');
    else if (this.type === 'file' && !this.isConnected) note('files');
    click.call(this);
  };
  // Every phone can share, and the choices there include a copy of what is sent.
  navigator.share = async ({ url, text }) => {
    note('share');
    if (url ?? text) await navigator.clipboard.writeText(url ?? text);
  };
  navigator.canShare = () => true;

  const { userAgentData } = navigator;
  if (userAgentData)
    Object.defineProperty(navigator, 'userAgentData', {
      value: {
        brands: [...userAgentData.brands, { brand: 'Google Chrome', version: '1' }],
        mobile: userAgentData.mobile,
        platform: userAgentData.platform,
      },
    });
  // A test browser has no voices. This one is only silent.
  let saying;
  Object.defineProperty(window, 'speechSynthesis', {
    value: Object.assign(new EventTarget(), {
      getVoices: () => (given.aloud ? [{ name: 'Stand-in', lang: given.aloud }] : []),
      cancel: () => clearTimeout(saying),
      speak(speech) {
        const time = (speech.text.length * 60) / (speech.rate || 1);
        saying = setTimeout(() => speech.onend?.(new Event('end')), time);
      },
    }),
  });
  let fetched = false;
  const wait = (time) => new Promise((done) => setTimeout(done, time));
  const ask = window.fetch;
  window.fetch = async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input, location.href);
    if (!given.reads || !pathname.endsWith('/assistant/understanding')) return ask(input, init);
    if ((init?.method ?? input.method ?? 'GET') === 'GET')
      return Response.json({ reader: { by: 'server', model: 'stand-in' } });
    await wait(1500);
    return Response.json({ value: JSON.parse(given.reads), by: 'server' });
  };
  /** Behaves as the recognizer of Chrome 159 did when it was measured on a Mac. */
  window.SpeechRecognition = class extends EventTarget {
    static async available() {
      if (given.speech === 'missing') return 'unavailable';
      return fetched || given.speech === 'ready' ? 'available' : 'downloadable';
    }
    static async install() {
      if (given.speech === 'missing') return false;
      if (given.speech === 'stuck') await new Promise(() => {});
      if (given.speech === 'download' && !fetched) await wait(6000);
      fetched = true;
      return true;
    }
    #running = false;
    #tell(type, more = {}) {
      this.dispatchEvent(Object.assign(new Event(type), more));
    }
    #end(error) {
      if (!this.#running) return;
      this.#running = false;
      if (error) this.#tell('error', { error });
      this.#tell('end');
    }
    start() {
      if (this.#running) throw new DOMException('It has started already.', 'InvalidStateError');
      this.#running = true;
      void this.#listen();
    }
    async #listen() {
      note('microphone');
      if (this.processLocally && !fetched && given.speech !== 'ready')
        // Without an "end" after it.
        return this.#tell('error', { error: 'language-not-supported' });
      if (given.microphone === 'deny') return this.#end('not-allowed');
      this.#tell('start');
      // Nothing more comes while the question of the browser is open.
      if (given.microphone !== 'allow') return;
      await wait(600);
      this.#tell('audiostart');
      const wrong = given.speaks && !this.lang.startsWith(given.speaks);
      const words = (wrong ? 'Loo sing the are ten' : given.hear).split(' ').filter(Boolean);
      for (let count = 1; count <= words.length; count++) {
        await wait(220);
        if (!this.#running) return;
        const result = [{ transcript: words.slice(0, count).join(' '), confidence: 1 }];
        this.#tell('result', {
          resultIndex: 0,
          results: [Object.assign(result, { isFinal: count === words.length })],
        });
      }
      if (words.length) return;
      await wait(5000);
      this.#end('no-speech');
    }
    stop() {
      this.#end();
    }
    abort() {
      this.#end('aborted');
    }
  };
}

/** What a person or a screen reader could notice, and what the page asked of the browser. */
export const notice = (page) =>
  Promise.all([
    page.url(),
    page.locator('body').ariaSnapshot(),
    page.evaluate(() => {
      const { activeElement: at } = document;
      const typing = at?.matches('input, textarea, [contenteditable]');
      return [
        typing && [...document.querySelectorAll('*')].indexOf(at),
        // The snapshot leaves this one out.
        ...[...document.querySelectorAll('[aria-current]')].map((one) => one.textContent),
        ...window.tupaAsked,
      ].join();
    }),
  ]).then(
    (parts) => parts.join('\n'),
    // The page is changing right now.
    () => Symbol('changing'),
  );

/** Runs in the page before the app. The clock starts at another time and goes on from there. */
export function setClock(start) {
  const ahead = start - Date.now();
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...given) {
      if (given.length) super(...given);
      else super(Real.now() + ahead);
    }
    static now() {
      return Real.now() + ahead;
    }
  };
  // The worker that stamps each change needs the same clock. The demo server follows the page and
  // refuses what comes from more than two minutes ahead of it. Other workers keep their own address,
  // as they load files that lie beside them.
  const RealWorker = globalThis.Worker;
  if (!RealWorker) return;
  const clock = `data:text/javascript,${encodeURIComponent(`(${setClock})(Date.now() + ${ahead})`)}`;
  globalThis.Worker = class extends RealWorker {
    constructor(address, options) {
      const script = `import ${JSON.stringify(clock)};\nimport ${JSON.stringify(new URL(address, location.href).href)};`;
      const isStamping = String(address).includes('leader.worker');
      super(
        isStamping ? URL.createObjectURL(new Blob([script], { type: 'text/javascript' })) : address,
        options,
      );
    }
  };
}

/**
 * A quick person starts the next change of the page before the last one ends, and a busy computer
 * may take too long for one. The page changes all the same.
 */
export const harmless = (message) =>
  /^Transition was (skipped|aborted because of timeout)/.test(message);

/** Runs in the page before the app. Drawn surfaces take most of the time where there is no graphics card. */
export function withoutDrawing() {
  // oxlint-disable-next-line typescript/unbound-method
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
    return kind.startsWith('webgl') ? null : original.call(this, kind, ...args);
  };
}
