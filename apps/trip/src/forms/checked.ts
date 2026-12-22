import { calm, shake } from '@tupa/controls';
import { type RefObject, useRef, useState } from 'react';

/** Shows what is wrong, also when it lies outside the visible part of the form. */
export function point(element: Element | null | undefined) {
  if (!element) return;
  shake(element as HTMLElement);
  let view = element.parentElement;
  while (view && !/auto|scroll/.test(getComputedStyle(view).overflowY)) view = view.parentElement;
  const [box, frame] = [element.getBoundingClientRect(), view?.getBoundingClientRect()];
  view?.scrollBy({
    top: box.top + box.height / 2 - frame!.top - frame!.height / 2,
    behavior: calm() ? 'auto' : 'smooth',
  });
}

/**
 * Checks a value that lives somewhere else. `validate` returns a message, or null when the value is
 * fine. The message goes away as soon as the value is right, and never appears while typing.
 */
export function useChecked<E extends HTMLInputElement | HTMLTextAreaElement>(
  value: string,
  validate: (value: string) => string | null,
) {
  const ref = useRef<E>(null);
  const [asked, setAsked] = useState(false);
  const message = validate(value);
  if (asked && !message) setAsked(false);
  return {
    check: () => {
      setAsked(Boolean(message));
      if (!message) return true;
      point(ref.current);
      ref.current?.focus({ preventScroll: true });
      return false;
    },
    /** Whoever starts over needs no complaint about before. */
    clear: () => setAsked(false),
    props: { ref: ref as RefObject<E | null>, value, error: asked ? message : null },
  };
}
