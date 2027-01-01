import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import { Pages } from './pages';
import { Scroll } from './scroll';
import type { View, ViewProps } from './view';

/** The text of the book, as pages that turn or as one page that scrolls. */
export function BookView({ ref, ...props }: ViewProps & { ref: Ref<View> }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<Pages | Scroll>(undefined);
  const latest = useRef(props);
  latest.current = props;
  const { look, label } = props;
  const isScrolling = look.turning === 'scroll';
  useImperativeHandle(ref, () => ({
    turn: (by) => view.current!.turn(by),
    go: (place) => view.current!.go(place),
    reveal: (from) => view.current!.reveal(from),
    pieces: () => view.current?.pieces() ?? [],
    creep: (by) => {
      if (view.current instanceof Scroll) view.current.creep(by);
    },
  }));
  useLayoutEffect(() => {
    const get = () => latest.current;
    const made = isScrolling ? new Scroll(host.current!, get) : new Pages(host.current!, get);
    view.current = made;
    made.settle(get().look);
    return () => made.close();
  }, [isScrolling]);
  const { size, face, leading, margin, spread, turning } = look;
  const laid = useRef('');
  useLayoutEffect(() => {
    const key = [size, face, leading, margin, spread].join();
    const isNew = laid.current && laid.current !== key;
    laid.current = key;
    view.current!.settle(look);
    // Every line stands elsewhere now, so the page fades in instead of jumping.
    if (isNew) host.current!.animate({ opacity: [0, 1] }, { duration: 200, easing: 'ease' });
  }, [size, face, leading, margin, spread, turning]);
  useLayoutEffect(() => view.current!.relabel(), [label]);
  // Letters change their width once the font of the page is there.
  useEffect(() => {
    let isCurrent = true;
    void document.fonts.ready.then(() => isCurrent && view.current?.settle(latest.current.look));
    return () => {
      isCurrent = false;
    };
  }, [face]);
  return <div ref={host} className="bk-host" data-scroll={isScrolling || undefined} />;
}
