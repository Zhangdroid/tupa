import { useState } from 'react';

const without = <T extends object>(from: Partial<T>, keys: readonly (keyof T)[]) =>
  Object.fromEntries(
    Object.entries(from).filter(([key]) => !keys.includes(key as keyof T)),
  ) as Partial<T>;

/**
 * The values of a form that a sentence can fill in. What someone chose by hand counts most, then
 * what the sentence says now, then what it said before, then what was there at first.
 */
export function useLayers<T extends object>(first: () => T, read: Partial<T> = {}) {
  const [base] = useState(first);
  const [settled, setSettled] = useState<Partial<T>>({});
  const [own, setOwn] = useState<Partial<T>>({});
  return {
    values: { ...base, ...settled, ...read, ...own } as T,
    set: (patch: Partial<T>) => setOwn((before) => ({ ...before, ...patch })),
    /** Whether the sentence, and not a hand, says this now. */
    isRead: (key: keyof T) => key in read && !(key in own),
    /** Whether the sentence said this, and no hand has changed the form. */
    isSaid: (key: keyof T) => (key in read || key in settled) && !Object.keys(own).length,
    /** Keeps what the sentence says when its words are about to go. */
    settle: () => setSettled((before) => ({ ...before, ...read })),
    /** A better reading of the words that are gone. Choices made by hand stay. */
    learn: (facts: Partial<T>) => setSettled((before) => ({ ...before, ...facts })),
    /** Another sentence begins, so what the one before said no longer counts. */
    forget: () => setSettled({}),
    /** The sentence is newer than the choices made by hand. */
    giveWay: (keys: readonly (keyof T)[]) => setOwn((before) => without(before, keys)),
  };
}
