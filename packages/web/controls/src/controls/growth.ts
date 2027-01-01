import type { RefObject } from 'react';
import { calm } from '../engine/motion';
import { animationsIn } from '../engine/moving';
import { hasStage, onFrame, wake } from '../engine/stage';
import { useBrowserLayoutEffect } from '../hooks';

const MS = 420;
/** The most that one frame moves on, so that every change is seen on the way. */
const SLOWEST = 34;
const EASING = 'cubic-bezier(0.3, 0.9, 0.25, 1)';
/** Something inside that already animates its own height is followed, not animated twice. */
const RESIZES = ['height', 'gridTemplateRows', 'maxHeight', 'blockSize'];

/** So much more than what moves by itself inside is a change of its own, and not a line that wraps. */
const OWN_CHANGE = 24;

/** A paused one is moved by the frame loop, see below. */
const isGoing = ({ playState }: Animation) => playState === 'running' || playState === 'paused';

const hasOwnMotion = (box: Element) => (animation: Animation) => {
  const { effect } = animation;
  if (!(effect instanceof KeyframeEffect)) return false;
  // A sheet that closes lies above the page and takes no room in it.
  const sheet = effect.target?.closest('dialog');
  return (
    isGoing(animation) &&
    !(sheet && sheet !== box && box.contains(sheet)) &&
    effect.getKeyframes().some((frame) => RESIZES.some((name) => name in frame))
  );
};

/** How far an element is below the top of its parent, wherever the parent is scrolled to. */
const offsetIn = (parent: Element, element: Element) =>
  element.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop;

const isBlock = (element: Element): element is HTMLElement =>
  element instanceof HTMLElement && !element.popover && element.tagName !== 'DIALOG';

/** Every growing element on the page, so that the innermost one can go first. */
const growers = new WeakMap<Element, () => void>();

/**
 * Animates every change of the height of an element, whatever causes it. What lies below a change
 * glides to its new place and what is new fades in. The height stays automatic, so nothing is cut
 * off while nothing moves. `scroller` is the part that scrolls once the element is at its tallest.
 */
export const useGrowth = (ref: RefObject<HTMLElement | null>, scroller?: string) => {
  useBrowserLayoutEffect(() => {
    const box = ref.current!;
    const scrolls = scroller ? box.querySelector(scroller) : null;
    let height = 0;
    let width = 0;
    let content = 0;
    let growing: Animation | undefined;
    let places = new Map<Element, number>();
    /** How far below the top of all, and how tall. */
    let bounds = new Map<Element, { top: number; tall: number }>();
    const glides = new Map<Element, Animation>();

    /**
     * The browser may show words at a later place than the glass that was drawn for them. So the
     * loop that draws the glass also moves the words, and on a slow device both are late together.
     */
    let elapsed = 0;
    let leave = () => {};
    const start = (element: HTMLElement, frames: Keyframe[]) => {
      const animation = element.animate(frames, { duration: MS, easing: EASING });
      if (hasStage()) animation.pause();
      return animation;
    };
    const step = (dt: number) => {
      // A device that is busy would jump to the end. It takes a little longer there instead.
      elapsed += Math.min(dt * 1000, SLOWEST);
      for (const animation of [growing, ...glides.values()]) {
        if (!animation || !isGoing(animation)) continue;
        if (elapsed < MS) animation.currentTime = elapsed;
        else animation.finish();
      }
      if (elapsed < MS) wake();
      else leave();
    };

    /** Goes through the elements in it. One that grows by itself takes care of its own content. */
    const eachBlock = (visit: (element: HTMLElement, parent: Element) => boolean) => {
      const walk = (parent: Element, depth: number) => {
        for (const element of parent.children) {
          if (!isBlock(element) || !visit(element, parent)) continue;
          if (depth < 8 && !growers.has(element)) walk(element, depth + 1);
        }
      };
      walk(box, 0);
    };
    const remember = () => {
      places = new Map();
      bounds = new Map();
      const start = box.getBoundingClientRect().top;
      eachBlock((element, parent) => {
        places.set(element, offsetIn(parent, element));
        bounds.set(element, {
          top: element.getBoundingClientRect().top - start,
          tall: element.offsetHeight,
        });
        return true;
      });
    };
    const stop = () => {
      for (const glide of glides.values()) glide.cancel();
      glides.clear();
    };

    /**
     * Whether a person sees anything of a change. A long list that gets more at its end, far below the
     * screen, would otherwise lay itself out again in every frame while someone scrolls through it.
     */
    const isInSight = (from: number, to: number) => {
      const start = box.getBoundingClientRect().top;
      if (start + Math.min(from, to) < innerHeight) return true;
      // What has gone was perhaps on the screen.
      for (const [element, { top, tall }] of bounds)
        if (!box.contains(element) && start + top < innerHeight && start + top + tall > 0)
          return true;
      const isSeen = (parent: Element): boolean => {
        let isElsewhere = false;
        for (const element of parent.children) {
          if (!isBlock(element)) continue;
          const old = places.get(element);
          const by = old === undefined ? 0 : old - offsetIn(parent, element);
          const taller = element.offsetHeight - (bounds.get(element)?.tall ?? 0);
          const isMoved = old === undefined || Math.abs(by) >= 1;
          if (!isMoved && Math.abs(taller) < 1) continue;
          isElsewhere = true;
          const { top, bottom } = element.getBoundingClientRect();
          const isOnScreen =
            Math.min(top, top + by) < innerHeight && Math.max(bottom, bottom + by) > 0;
          // One that grows by itself has answered this already.
          if (isOnScreen && (isMoved || (!growers.has(element) && isSeen(element)))) return true;
        }
        return !isElsewhere;
      };
      return isSeen(box);
    };

    /**
     * Whether what animates its own height inside explains how much taller or shorter this one got.
     * A message may fold away in the moment in which a form opens below it.
     */
    const isFollowing = (by: number) => {
      const inside = animationsIn(box).filter(hasOwnMotion(box));
      if (!inside.length) return false;
      const targets = new Set(inside.map(({ effect }) => (effect as KeyframeEffect).target));
      let explained = 0;
      for (const target of targets) {
        const old = target && bounds.get(target);
        // Nobody knows how tall it was, so all of it may come from there.
        if (!old) return true;
        explained += Math.abs((target as HTMLElement).offsetHeight - old.tall);
      }
      return Math.abs(by) - explained < OWN_CHANGE;
    };

    /** Compares every element with where it was and lets it move on from there. */
    const glide = (before: Map<Element, number>, shifts: Map<Element, number>) => {
      const moves: [HTMLElement, number | null][] = [];
      eachBlock((element, parent) => {
        const old = before.get(element);
        if (old === undefined) {
          // A word in a sentence belongs to the words beside it.
          if (getComputedStyle(element).display === 'inline') return false;
          const isMoving = animationsIn(element).length > 0;
          if (element.offsetHeight >= 20 && !isMoving) moves.push([element, null]);
          return false;
        }
        const by = old + (shifts.get(element) ?? 0) - offsetIn(parent, element);
        if (Math.abs(by) >= 1 && getComputedStyle(element).position !== 'absolute')
          moves.push([element, by]);
        return true;
      });
      for (const [element, by] of moves) {
        if (by === null) {
          element.setAttribute('data-fades', ''); // Its glass fades along with it.
          // It waits until what glides away has left its place.
          const arrival = start(element, [
            { opacity: 0 },
            { opacity: 0, offset: 0.7 },
            { opacity: 1 },
          ]);
          arrival.onfinish = arrival.oncancel = () => element.removeAttribute('data-fades');
          glides.set(element, arrival);
        } else {
          const move = [{ translate: `0 ${by}px` }, { translate: '0 0' }];
          glides.set(element, start(element, move));
        }
      }
    };

    const follow = () => {
      const moving = growing && isGoing(growing) ? growing : undefined;
      const from = moving ? box.offsetHeight : height;
      const began = moving?.startTime ?? null;
      const at = moving?.currentTime ?? null;
      moving?.cancel();
      const to = box.offsetHeight;
      const nextWidth = box.offsetWidth;
      const nextContent = scrolls?.scrollHeight ?? 0;
      if (Math.abs(to - height) < 1 && nextWidth === width && Math.abs(nextContent - content) < 1) {
        if (moving) {
          // The same start keeps it on time, however often this happens.
          if (hasStage()) moving.pause();
          else moving.play();
          if (began === null) moving.currentTime = at;
          else moving.startTime = began;
        } else if (!glides.size) remember();
        return;
      }
      const isNew = !height || !to || nextWidth !== width;
      const shifts = new Map<Element, number>();
      for (const element of glides.keys()) {
        const [, y = '0'] = getComputedStyle(element).translate.split(' ');
        shifts.set(element, parseFloat(y));
      }
      stop();
      growing = undefined;
      height = to;
      width = nextWidth;
      content = nextContent;
      const before = places;
      const isStill =
        isNew || calm() || (!moving && isFollowing(to - from)) || !isInSight(from, to);
      box.toggleAttribute('data-grows', !isStill);
      remember();
      if (isStill) return;
      const next = start(box, [{ height: `${from}px` }, { height: `${to}px` }]);
      growing = next;
      next.onfinish = () => {
        box.removeAttribute('data-grows');
        stop();
        remember();
      };
      // With the old height in place, only what really moved is off.
      glide(before, shifts);
      leave();
      if (!hasStage()) return;
      elapsed = 0;
      const remove = onFrame(step);
      leave = () => {
        leave = () => {};
        remove();
      };
    };
    growers.set(box, follow);

    const watched = new Set<Element>();
    const size = new ResizeObserver(follow);
    const watch = () => {
      const inside = [...(scrolls?.children ?? [])];
      const now = new Set([
        ...box.children,
        ...inside,
        ...inside.flatMap((element) => [...element.children]),
      ]);
      if (scrolls) now.delete(scrolls);
      for (const element of watched) {
        if (now.has(element)) continue;
        size.unobserve(element);
        watched.delete(element);
      }
      for (const element of now) {
        if (watched.has(element)) continue;
        watched.add(element);
        // Fonts, pictures and the width of the window also change the height.
        size.observe(element);
      }
    };
    // This runs before the next frame, so the new height is never seen too early.
    const changes = new MutationObserver(() => {
      watch();
      for (const element of box.querySelectorAll('[data-growth]')) growers.get(element)?.();
      follow();
    });
    changes.observe(box, {
      childList: true,
      characterData: true,
      subtree: true,
      attributeFilter: ['open'], // A folded part changes nothing but this.
    });
    box.setAttribute('data-growth', '');
    watch();
    follow();
    return () => {
      growers.delete(box);
      changes.disconnect();
      size.disconnect();
      leave();
      stop();
      growing?.cancel();
      box.removeAttribute('data-grows');
    };
  }, [ref, scroller]);
};
