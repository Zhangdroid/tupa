export interface KeptWords {
  tripId: string;
  day?: string | undefined;
  home: boolean;
  line: string;
}

const key = 'tupa-trip-words';

/** The words in the open form, for the case that the page goes away under it. */
export function keepWords(words: KeptWords | undefined) {
  try {
    if (words) sessionStorage.setItem(key, JSON.stringify(words));
    else sessionStorage.removeItem(key);
  } catch {
    // Without storage they are gone, as before.
  }
}

/** What the last page left in a form. It is offered once. */
export function takeWords(): KeptWords | undefined {
  try {
    const kept = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return kept ? (JSON.parse(kept) as KeptWords) : undefined;
  } catch {
    return undefined;
  }
}
