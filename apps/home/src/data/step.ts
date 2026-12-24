import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/** What lies open over the page. */
type Step = 'thing' | 'readers';

const stepIn = (state: object) => ('step' in state ? state.step : undefined);

/** Whether anything lies open over the page. */
export const useHasStep = () => useLocation({ select: ({ state }) => Boolean(stepIn(state)) });

/** An open sheet is a step of its own, so that the way back closes it and does not leave the page. */
export function useStep(step: Step): [boolean, (open: boolean) => void] {
  const navigate = useNavigate();
  const router = useRouter();
  const isOpen = useLocation({ select: ({ state }) => stepIn(state) === step });
  const isClosing = useRef(false);
  useEffect(() => {
    isClosing.current = false;
  }, [isOpen]);
  const setOpen = (open: boolean) => {
    // The browser goes back a moment later. A second wish to close must not leave the page.
    if (open === isOpen || isClosing.current) return;
    if (open)
      void navigate({
        to: '.',
        search: true,
        state: (before) => ({ ...before, step }),
        resetScroll: false,
      });
    else {
      isClosing.current = true;
      router.history.back();
    }
  };
  return [isOpen, setOpen];
}
