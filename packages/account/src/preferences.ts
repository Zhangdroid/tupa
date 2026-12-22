import type { TupaClient } from '@tupa/sdk';
import { faces, type PersonFace } from './faces';
import { type Language, languages } from './languages';

/** The regions that pay with each currency we offer. */
const regionsOf = {
  AUD: 'AU',
  BRL: 'BR',
  CAD: 'CA',
  CHF: 'CH LI',
  CNY: 'CN',
  EUR: 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK',
  GBP: 'GB',
  HKD: 'HK',
  INR: 'IN',
  JPY: 'JP',
  KRW: 'KR',
  MXN: 'MX',
  NZD: 'NZ',
  SEK: 'SE',
  SGD: 'SG',
  THB: 'TH',
  TWD: 'TW',
  USD: 'US PR EC SV',
} as const;
export type Currency = keyof typeof regionsOf;
export const currencies = Object.keys(regionsOf) as Currency[];

export interface PreferenceValues {
  language: Language;
  colors: 'light' | 'dark';
  temperature: 'celsius' | 'fahrenheit';
  clock: '12' | '24';
  weekStart: 'monday' | 'saturday' | 'sunday';
  /** What amounts start in, such as `USD`. */
  currency: Currency;
  /** Photos and texts about sights, which the server looks up elsewhere. Shown while nothing is chosen. */
  sights: 'hidden';
  /** Stands for the person, also in place of their photo. */
  face: PersonFace;
}
export type PreferenceKey = keyof PreferenceValues;

const options: { [Key in PreferenceKey]: readonly PreferenceValues[Key][] } = {
  language: languages,
  colors: ['light', 'dark'],
  temperature: ['celsius', 'fahrenheit'],
  clock: ['12', '24'],
  weekStart: ['monday', 'saturday', 'sunday'],
  currency: currencies,
  sights: ['hidden'],
  face: faces,
};
const keys = Object.keys(options) as PreferenceKey[];

/** The script that runs before the first frame reads this one too. */
export const colorsKey = 'tupa.appearance';
const place = (key: PreferenceKey) => (key === 'colors' ? colorsKey : `tupa.${key}`);
const pendingKey = 'tupa.preferences.pending';
const ownerKey = 'tupa.preferences.owner';

type Changes = { [key: string]: string | null };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Remote = Pick<TupaClient, 'settings' | 'changeSettings'>;

/**
 * What a person chose for all of their apps. A missing choice follows the device. This browser
 * keeps a copy, so choices work offline and before signing in, and `sync` brings them to the
 * person's other devices.
 */
export class Preferences {
  private listeners = new Set<() => void>();
  private snapshot: Partial<PreferenceValues> | undefined;
  private running: Promise<void> | undefined;

  constructor(private storage: () => Store | undefined = () => globalThis.localStorage) {}

  get values() {
    return (this.snapshot ??= this.read());
  }
  subscribe = (listener: () => void) => {
    // Other tabs write to the same storage.
    if (!this.listeners.size) globalThis.addEventListener?.('storage', this.changed);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) globalThis.removeEventListener?.('storage', this.changed);
    };
  };

  /** `undefined` goes back to following the device. */
  set<Key extends PreferenceKey>(key: Key, value: PreferenceValues[Key] | undefined) {
    // Private browsing can refuse storage. The choice then lasts until the page closes.
    const next = { ...this.values, [key]: value };
    this.put(place(key), value);
    this.savePending({ ...this.pending(), [key]: value ?? null });
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  /** Whether a choice made here has not reached the person's server. */
  get waiting() {
    return Object.keys(this.pending()).length > 0;
  }

  /** Sends what changed here and takes over the rest. `isCurrent` says if the person is still signed in. */
  async sync(remote: Remote, person: string, isCurrent = () => true) {
    while (this.running) await this.running.catch(() => {});
    this.running = this.exchange(remote, person, isCurrent);
    try {
      await this.running;
    } finally {
      this.running = undefined;
    }
  }

  private async exchange(remote: Remote, person: string, isCurrent: () => boolean) {
    const owner = this.get(ownerKey);
    let sent = this.pending();
    let saved: { [key: string]: string };
    if (owner === person) {
      saved = Object.keys(sent).length
        ? await remote.changeSettings(sent)
        : await remote.settings();
    } else {
      saved = await remote.settings();
      // Choices from before the first sign-in fill the gaps. Those of someone else stay out.
      const known = saved;
      sent = owner
        ? {}
        : Object.fromEntries(Object.entries(this.values).filter(([key]) => !(key in known)));
      if (Object.keys(sent).length && isCurrent()) saved = await remote.changeSettings(sent);
    }
    if (!isCurrent()) return;
    // A choice made while this was on its way goes next, and is not replaced now.
    const later =
      owner === person
        ? Object.fromEntries(
            Object.entries(this.pending()).filter(([key, value]) => sent[key] !== value),
          )
        : {};
    for (const key of keys) if (!(key in later)) this.put(place(key), saved[key]);
    this.savePending(later);
    this.put(ownerKey, person);
    this.changed();
  }

  private changed = () => {
    const next = this.read();
    if (keys.every((key) => next[key] === this.values[key])) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  };

  private read(): Partial<PreferenceValues> {
    // A newer app may have saved a value that this one does not know.
    const known = keys.map((key) => {
      const saved = this.get(place(key));
      return [key, (options[key] as readonly string[]).find((option) => option === saved)];
    });
    return Object.fromEntries(known.filter(([, value]) => value)) as Partial<PreferenceValues>;
  }
  private pending(): Changes {
    try {
      return (JSON.parse(this.get(pendingKey) ?? '{}') ?? {}) as Changes;
    } catch {
      return {};
    }
  }
  private savePending(changes: Changes) {
    this.put(pendingKey, Object.keys(changes).length ? JSON.stringify(changes) : undefined);
  }
  private get(key: string) {
    try {
      return this.storage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  private put(key: string, value: string | undefined) {
    try {
      if (value === undefined) this.storage()?.removeItem(key);
      else this.storage()?.setItem(key, value);
    } catch {
      // See `set`.
    }
  }
}

/** The choices in this browser. Every Tupa app on a server shares them. */
export const preferences = new Preferences();

/**
 * A language with the region of the reader and what they chose, such as `en-GB-u-fw-mon-hc-h23`.
 * `Intl` and the controls read the clock and the week from it, and `usesFahrenheit` the degrees.
 */
export function regional(
  language: string,
  chosen: Partial<PreferenceValues> = preferences.values,
  own: readonly string[] = navigator.languages,
) {
  const base = language.split('-')[0];
  const tag = own.find((candidate) => candidate.split('-')[0] === base) ?? language;
  const extensions = [
    chosen.weekStart && `fw-${chosen.weekStart.slice(0, 3)}`,
    chosen.clock && `hc-${chosen.clock === '24' ? 'h23' : 'h12'}`,
    chosen.temperature && `mu-${chosen.temperature === 'celsius' ? 'celsius' : 'fahrenhe'}`,
  ].filter(Boolean);
  const { baseName } = new Intl.Locale(tag);
  return extensions.length ? `${baseName}-u-${extensions.join('-')}` : tag;
}

/** Expects a result of `regional`. */
export function usesFahrenheit(locale: string) {
  const unit = /-mu-(\w+)/.exec(locale)?.[1];
  if (unit) return unit === 'fahrenhe';
  return /^(US|LR|KY|BS|PW|FM|MH)$/.test(new Intl.Locale(locale).maximize().region ?? '');
}

/**
 * The currency that amounts start in. The first browser language with a region decides, because
 * someone who reads Chinese may well live in California.
 */
export function homeCurrency(
  chosen: Partial<PreferenceValues> = preferences.values,
  own: readonly string[] = navigator.languages,
): Currency {
  if (chosen.currency) return chosen.currency;
  const locales = own.map((tag) => new Intl.Locale(tag));
  const region =
    locales.find((locale) => locale.region)?.region ?? locales[0]?.maximize().region ?? 'US';
  return currencies.find((currency) => regionsOf[currency].split(' ').includes(region)) ?? 'USD';
}
