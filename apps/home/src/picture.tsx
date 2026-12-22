import { palettes, Scene, type SceneName, type SceneStage } from '@tupa/scenes';
import { useEffect, useRef } from 'react';

// The panel behind it is dark in both color schemes.
const night = { light: palettes.dusk.dark, dark: palettes.dusk.dark };

/** A grain scene that turns a little towards the pointer. */
export const Picture = ({ scene }: { scene: SceneName }) => {
  const stage = useRef<SceneStage>(null);
  useEffect(() => {
    const turn = ({ clientX, pointerType }: PointerEvent) => {
      if (pointerType === 'mouse') stage.current?.turn((clientX / innerWidth - 0.5) * 0.3);
    };
    addEventListener('pointermove', turn);
    return () => removeEventListener('pointermove', turn);
  }, []);
  return <Scene scene={scene} palette={night} className="th-scene" stage={stage} />;
};
