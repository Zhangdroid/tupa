import {
  createContext,
  use,
  useCallback,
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

/**
 * One illustration for the whole app. A screen marks where it belongs with `SceneSlot`. Moving to
 * another screen flies the same picture to its new place, and morphs it if the trip changed.
 */
export function SceneLayer({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState<Claim[]>([]);
  const stage = useRef<SceneStage>(null);
  const layer = useRef<HTMLDivElement>(null);
  const box = useRef<Box>(undefined);
  const current = claims.at(-1);
  const [last, setLast] = useState<SceneName>();
  if (current && current.scene !== last) setLast(current.scene);

  const claim = useCallback((next: Claim) => {
    setClaims((all) => [...all, next]);
    return () => setClaims((all) => all.filter((item) => item !== next));
  }, []);
  const value = useMemo(() => ({ claim, stage }), [claim]);

  useLayoutEffect(() => {
    const element = layer.current;
    if (!element || !current) return;
    const place = (animate: boolean) => {
      const from = box.current;
      const to = boxOf(current.slot);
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
    observer.observe(current.slot);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [current]);

  return (
    <Context value={value}>
      {last && (
        <div ref={layer} className="scene-layer" data-hidden={!current || undefined}>
          <Scene scene={last} palette={palettes.dusk} className="scene" stage={stage} />
        </div>
      )}
      {children}
    </Context>
  );
}

export function useSceneStage() {
  return use(Context)!.stage;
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
