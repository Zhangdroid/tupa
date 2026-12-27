import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { calm } from '../engine/motion';
import { animationsIn } from '../engine/moving';
import { Icon, type IconName } from '../icon';
import { Niche } from './decoration';

export interface PathPage {
  href: string;
  label: string;
  /** The parts of this page. They unfold below it while it is open. */
  parts?: readonly { id: string; label: string }[];
}
export interface PathGroup {
  id: string;
  label: string;
  icon: IconName;
  /** The page of the group itself. Without it the name only unfolds the group. */
  href?: string;
  pages: readonly PathPage[];
}
export interface PathNavProps {
  /** Names the list for a screen reader. */
  label: string;
  /** The page above all groups. */
  start?: PathPage;
  groups: readonly PathGroup[];
  /** The `href` of the open page. */
  at: string;
  /** Goes to a page without loading it again. Return `true` when that is done. */
  onOpen?: (href: string) => boolean;
  /** For many groups: smaller openings that stand closer together. */
  dense?: boolean;
  className?: string;
}

/** How far from the top of the window a part counts as the one that is read. */
const READING = 0.3;

/** The part of the page that someone is reading, by its ID. */
const useReading = (ids: string) => {
  const [reading, setReading] = useState('');
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = innerHeight * READING;
      const atEnd = scrollY > 0 && scrollY + innerHeight >= document.body.scrollHeight - 4;
      let found = '';
      for (const id of ids ? ids.split(' ') : []) {
        const top = document.getElementById(id)?.getBoundingClientRect().top ?? Infinity;
        if (top < line || (atEnd && top < innerHeight)) found = id;
      }
      setReading(scrollY > 8 ? found : '');
    };
    const later = () => (frame ||= requestAnimationFrame(read));
    later();
    addEventListener('scroll', later, { passive: true });
    addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', later);
      removeEventListener('resize', later);
    };
  }, [ids]);
  return reading;
};

/**
 * The list beside the pages of a guide. Each group is an opening in the wall, and its pages are the
 * stops of a path that unfolds from it. One light walks along the path: it stands at the open page
 * and goes down with the part that is read.
 */
export const PathNav = ({
  label,
  start,
  groups,
  at,
  onOpen,
  dense,
  className = '',
}: PathNavProps) => {
  const nav = useRef<HTMLElement>(null);
  const lamp = useRef<HTMLElement>(null);
  const fields = useId();
  const home = groups.find(
    ({ href, pages }) => href === at || pages.some(({ href }) => href === at),
  );
  const page = home?.pages.find(({ href }) => href === at);
  // Someone may look into another group. Going to a page folds it again.
  const [looked, setLooked] = useState<{ at: string; group: string | undefined }>();
  const open = looked?.at === at ? looked.group : home?.id;
  const reading = useReading(page?.parts?.map(({ id }) => id).join(' ') ?? '');

  // The light follows its stop, also while the path above it folds and unfolds.
  const target = useRef('');
  const place = useRef<number>(undefined);
  const follow = useRef(() => {});
  useLayoutEffect(() => {
    let frame = 0;
    let until = 0;
    let last = 0;
    const step = (now: number) => {
      frame = 0;
      const stop = nav.current?.querySelector<HTMLElement>(target.current);
      const light = lamp.current;
      if (!stop || !light || !stop.offsetHeight) return;
      const box = nav.current!.getBoundingClientRect();
      const { top, height } = stop.getBoundingClientRect();
      const goal = top - box.top + nav.current!.scrollTop + height / 2;
      const passed = Math.min(0.05, (now - last) / 1000);
      last = now;
      const from = place.current;
      place.current =
        from === undefined || calm() ? goal : from + (goal - from) * (1 - Math.exp(-passed * 13));
      light.style.translate = `0 ${place.current}px`;
      if (now < until || Math.abs(goal - place.current) > 0.3) frame = requestAnimationFrame(step);
    };
    follow.current = () => {
      const now = performance.now();
      until = now + 520;
      if (frame) return;
      last = now;
      step(now);
    };
    const sizes = new ResizeObserver(() => follow.current());
    sizes.observe(nav.current!);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    target.current = `[data-stop="${reading || 'page'}"]`;
    follow.current();
  }, [at, open, reading]);

  // The open page is in sight, also in a list that is longer than the window.
  useEffect(() => {
    const show = () => {
      let box: HTMLElement | null = nav.current;
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
      const line = nav.current!.querySelector('[aria-current=page]');
      if (!box || !line || box === document.body || box === document.documentElement) return;
      const [frame, own] = [box.getBoundingClientRect(), line.getBoundingClientRect()];
      if (own.top > frame.top + 8 && own.bottom < frame.bottom - 48) return;
      box.scrollBy({
        top: own.top - frame.top - frame.height / 3,
        behavior: calm() ? 'instant' : 'smooth',
      });
    };
    // While the last group folds, the line is not in its place yet, and a slow computer takes longer.
    let gone = false;
    const unfolded = setTimeout(async () => {
      const moves = animationsIn(nav.current!);
      await Promise.allSettled(
        moves
          .filter(({ effect }) => Number.isFinite(effect?.getComputedTiming().endTime))
          .map(({ finished }) => finished),
      );
      if (!gone) show();
    }, 480);
    return () => {
      gone = true;
      clearTimeout(unfolded);
    };
  }, [at]);

  const go = (event: MouseEvent, href: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    if (onOpen?.(href)) event.preventDefault();
  };
  return (
    <nav
      ref={nav}
      className={`t-path-nav ${className}`.trim()}
      data-dense={dense ? '' : undefined}
      aria-label={label}
    >
      {start && (
        <a
          className="t-path-start"
          href={start.href}
          aria-current={at === start.href ? 'page' : undefined}
          onClick={(event) => go(event, start.href)}
        >
          <Niche icon="arch" lit={at === start.href} />
          {start.label}
        </a>
      )}
      {groups.map(({ id, label, icon, href, pages }) => {
        const isOpen = id === open;
        const fold = () => setLooked({ at, group: isOpen ? undefined : id });
        const name = (
          <>
            <Niche icon={icon} lit={id === home?.id} />
            <span>{label}</span>
          </>
        );
        return (
          <section key={id} data-open={isOpen ? '' : undefined}>
            {href ? (
              <a
                href={href}
                aria-current={href === at ? 'page' : undefined}
                aria-expanded={isOpen}
                aria-controls={`${fields}${id}`}
                onClick={(event) => {
                  if (href !== at) return go(event, href);
                  event.preventDefault();
                  fold();
                }}
              >
                {name}
              </a>
            ) : (
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={`${fields}${id}`}
                onClick={fold}
              >
                {name}
              </button>
            )}
            <div id={`${fields}${id}`} className="t-path-fold" inert={!isOpen}>
              <ul>
                {pages.map(({ href, label, parts }) => {
                  const here = href === at;
                  return (
                    <li key={href}>
                      <a
                        href={href}
                        aria-current={here ? 'page' : undefined}
                        data-stop={here ? 'page' : undefined}
                        onClick={(event) => go(event, href)}
                      >
                        {label}
                      </a>
                      {parts && parts.length > 0 && (
                        <div
                          className="t-path-fold"
                          data-open={here ? '' : undefined}
                          inert={!here}
                        >
                          <ul>
                            {parts.map((part) => (
                              <li key={part.id}>
                                <a
                                  href={`#${part.id}`}
                                  data-stop={here ? part.id : undefined}
                                  aria-current={
                                    here && reading === part.id ? 'location' : undefined
                                  }
                                >
                                  {part.label}
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        );
      })}
      <i
        ref={lamp}
        aria-hidden="true"
        data-on={open && open === home?.id && page ? '' : undefined}
      />
    </nav>
  );
};

/** On a phone the list folds away above the page. It closes once something in it is chosen. */
export const PathFold = ({ label, children }: { label: string; children: ReactNode }) => {
  const box = useRef<HTMLDetailsElement>(null);
  const onClick = ({ target }: MouseEvent) => {
    const link = (target as Element).closest('a');
    if (link && !link.hasAttribute('aria-expanded')) box.current!.open = false;
  };
  return (
    <details className="t-path-page" ref={box}>
      <summary>
        {label}
        <Icon name="down" />
      </summary>
      <div onClick={onClick}>{children}</div>
    </details>
  );
};
