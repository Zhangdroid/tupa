import { shake } from '@tupa/controls';
import { type RefObject, useRef, useState } from 'react';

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
      shake(ref.current);
      ref.current?.focus({ preventScroll: true });
      return false;
    },
    props: { ref: ref as RefObject<E | null>, value, error: asked ? message : null },
  };
}
