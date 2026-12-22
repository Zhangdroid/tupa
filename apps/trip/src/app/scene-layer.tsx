import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { palettes, Scene, sceneNames, type SceneName, type SceneStage } from '@tupa/scenes';

interface Claim {
  slot: HTMLElement;
  scene: SceneName;
}
interface Layer {
  claim: (claim: Claim) => () => void;
  stage: React.RefObject<SceneStage | null>;
  preview: (scene: SceneName | undefined) => void;
  current: Claim | undefined;
  shown: SceneName | undefined;
}
const Context = createContext<Layer | null>(null);

/** Records keep the scene as text. An unknown one, from a newer version, becomes the arch. */
export const sceneOf = (name: string | undefined): SceneName =>
  sceneNames.find((known) => known === name) ?? 'arch';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** Where the slot sits in the page, so the picture scrolls with it. */
const boxOf = (slot: HTMLElement): Box => {
  const { left, top, width, height } = slot.getBoundingClientRect();
  return { left: left + scrollX, top: top + scrollY, width, height };
};

/** Knows which screen is showing the illustration. `SceneCanvas` draws it. */
export function SceneProvider({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [previewed, preview] = useState<SceneName>();
  const stage = useRef<SceneStage>(null);
  const claim = useCallback((next: Claim) => {
    setClaims((all) => [...all, next]);
    return () => setClaims((all) => all.filter((item) => item !== next));
  }, []);
  const current = claims.at(-1);
  const shown = previewed ?? current?.scene;
  const value = useMemo(() => ({ claim, stage, preview, current, shown }), [claim, current, shown]);
  return <Context value={value}>{children}</Context>;
}

/**
 * One illustration for the whole app. A screen marks where it belongs with `SceneSlot`. Moving to
 * another screen flies the same picture to its new place, and morphs it if the trip changed.
 */
export function SceneCanvas() {
  const { current, shown, stage } = use(Context)!;
  const layer = useRef<HTMLDivElement>(null);
  const box = useRef<Box>(undefined);
  const slot = current?.slot;
  // The last scene stays while no screen shows one, so it is ready when the next screen does.
  const [last, setLast] = useState<SceneName>();
  if (shown && shown !== last) setLast(shown);
  const ready = last !== undefined;

  useLayoutEffect(() => {
    const element = layer.current;
    if (!element || !slot) return;
    const place = (animate: boolean) => {
      const from = box.current;
      const to = boxOf(slot);
      box.current = to;
      Object.assign(element.style, {
        left: `${to.left}px`,
        top: `${to.top}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
      });
      if (!animate || !from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const scale = Math.min(from.width / to.width, from.height / to.height);
      const x = from.left + from.width / 2 - to.left - to.width / 2;
      const y = from.top + from.height / 2 - to.top - to.height / 2;
      element.animate(
        [{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: 'none' }],
        { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.3, 1)' },
      );
    };
    place(true);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(slot);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [slot, ready]);

  return (
    last && (
      <div ref={layer} className="scene-layer" data-hidden={!current || undefined}>
        <Scene scene={last} palette={palettes.dusk} className="scene" stage={stage} />
      </div>
    )
  );
}

/** Shows another scene in place of the one on this screen until it is given `undefined`. */
export const useScenePreview = () => use(Context)!.preview;

/**
 * Swiping the picture morphs it towards the neighbour, exactly as far as the finger has moved.
 * Spread the result on a `SceneSlot`.
 */
export function useSceneSwipe(
  scenes: readonly SceneName[],
  index: number,
  onChange: (index: number) => void,
) {
  const { stage } = use(Context)!;
  const drag = useRef<{ x: number; at: number; last: number; time: number; speed: number }>(null);
  const [previous, next] = [scenes[index - 1], scenes[index + 1]];
  useEffect(() => {
    if (previous) stage.current?.prepare(previous);
    if (next) stage.current?.prepare(next);
  }, [stage, previous, next]);

  const end = (event: React.PointerEvent) => {
    const state = drag.current;
    drag.current = null;
    if (!state || Math.abs(state.at) < 0.001) return;
    const step = state.at > 0 ? 1 : -1;
    const flung = state.speed * step > 0.45;
    const going = event.type === 'pointerup' && (Math.abs(state.at) > 0.35 || flung);
    stage.current?.release(going ? 1 : 0, Math.min(6, Math.abs(state.speed) * 4));
    if (going) onChange(index + step);
  };
  return {
    onPointerDown(event: React.PointerEvent) {
      if (event.button || (event.target as Element).closest('button, a')) return;
      drag.current = {
        x: event.clientX,
        at: 0,
        last: event.clientX,
        time: event.timeStamp,
        speed: 0,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: React.PointerEvent) {
      const state = drag.current;
      if (!state) return;
      const elapsed = Math.max(1, event.timeStamp - state.time);
      state.speed = 0.6 * state.speed + (0.4 * (state.last - event.clientX)) / elapsed;
      [state.last, state.time] = [event.clientX, event.timeStamp];
      const at = (state.x - event.clientX) / Math.min(420, event.currentTarget.clientWidth);
      const target = scenes[index + (at > 0 ? 1 : -1)];
      state.at = target ? at : 0;
      if (target) stage.current?.scrub(scenes[index]!, target, Math.min(1, Math.abs(at)));
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

/** Reserves the place of the illustration on this screen. */
export function SceneSlot({
  scene,
  className,
  children,
  ...events
}: { scene: SceneName; className?: string; children?: ReactNode } & Pick<
  React.ComponentProps<'div'>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'
>) {
  const { claim } = use(Context)!;
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => claim({ slot: slot.current!, scene }), [claim, scene]);
  return (
    <div ref={slot} className={className} {...events}>
      {children}
    </div>
  );
}
