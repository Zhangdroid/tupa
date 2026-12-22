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
import {
  type PalettePair,
  type Place,
  Scene,
  sceneNames,
  type SceneName,
  type SceneStage,
} from '@tupa/scenes';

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
export { coverOf } from '@tupa/scenes/covers';

const Context = createContext<Layer | null>(null);

/** Records keep the scene as text. An unknown one, from a newer version, becomes the arch. */
export const sceneOf = (name: string | undefined): SceneName =>
  sceneNames.find((known) => known === name) ?? 'arch';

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

const FLIGHT = 620;
const easeOut = (t: number) => 1 - (1 - t) ** 4;

/**
 * One illustration for the whole app, drawn on the page itself. A screen marks where it belongs
 * with `SceneSlot`. Moving to another screen flies the same picture to its new place, and morphs it
 * if the scene changed. Its loose grains keep away from the text marked with `data-quiet`.
 */
export function SceneCanvas({
  palette,
  hidden = false,
}: {
  palette: PalettePair;
  /** While a photo is behind the page. The two are never on one screen. */
  hidden?: boolean;
}) {
  const { current, shown, stage } = use(Context)!;
  const place = useRef<Place>(undefined);
  const slot = current?.slot;
  // The last scene stays while no screen shows one, so it is ready when the next screen does.
  const [last, setLast] = useState<SceneName>();
  if (shown && shown !== last) setLast(shown);
  const ready = last !== undefined;

  // The canvas exists only after the effects of `Scene`, so this cannot be a layout effect.
  useEffect(() => {
    if (!slot || !ready) return;
    const from = place.current;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const started = performance.now();
    let frame = 0;
    const put = () => {
      cancelAnimationFrame(frame);
      const { x, y, width, height } = slot.getBoundingClientRect();
      const t = from && !calm ? Math.min(1, (performance.now() - started) / FLIGHT) : 1;
      const at = (a: number, b: number) => a + (b - a) * easeOut(t);
      place.current =
        from && t < 1
          ? {
              x: at(from.x, x),
              y: at(from.y, y),
              width: at(from.width, width),
              height: at(from.height, height),
            }
          : { x, y, width, height };
      stage.current?.moveTo(place.current);
      if (t < 1) frame = requestAnimationFrame(put);
    };
    put();
    const observer = new ResizeObserver(put);
    observer.observe(slot);
    observer.observe(document.body);
    addEventListener('scroll', put, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      removeEventListener('scroll', put);
    };
  }, [slot, ready, stage]);

  return (
    last && (
      <div className="a-scene" data-hidden={!current || hidden || undefined}>
        <Scene
          scene={last}
          palette={palette}
          stage={stage}
          spill
          quiet="[data-quiet], .ta-form"
          ground=".ta-ground"
        />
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
