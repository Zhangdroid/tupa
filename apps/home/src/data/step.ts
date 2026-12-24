import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/** What lies open over the page. */
type Step = 'thing' | 'readers';

const stepIn = (state: object) => ('step' in state ? state.step : undefined);

/** Whether anything lies open over the page. */
export const useHasStep = () => useLocation({ select: ({ state }) => Boolean(stepIn(state)) });

/** An open sheet is a step of its own, so that the way back closes it and does not leave the page. */
export function useStep(step: Step): [boolean, (open: boolean, holds?: object) => void, unknown] {
  const navigate = useNavigate();
  const router = useRouter();
  const isOpen = useLocation({ select: ({ state }) => stepIn(state) === step });
  /** What the step was opened with, which is still known after a reload. */
  const holds = useLocation({
    select: ({ state }) => (stepIn(state) === step && 'holds' in state ? state.holds : undefined),
  });
  const isClosing = useRef(false);
  useEffect(() => {
    isClosing.current = false;
  }, [isOpen]);
  const setOpen = (open: boolean, holds?: object) => {
    // The browser goes back a moment later. A second wish to close must not leave the page.
    if (open === isOpen || isClosing.current) return;
    if (open)
      void navigate({
        to: '.',
        search: true,
        state: (before) => ({ ...before, step, holds }),
        resetScroll: false,
      });
    else {
      isClosing.current = true;
      router.history.back();
    }
  };
  return [isOpen, setOpen, holds];
}
