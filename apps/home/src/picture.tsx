import { palettes, Scene, type SceneName, type SceneStage } from '@tupa/scenes';
import { useEffect, useRef } from 'react';

/** A grain scene without an edge. It turns a little towards the pointer, which parts its grains. */
export const Picture = ({ scene }: { scene: SceneName }) => {
  const stage = useRef<SceneStage>(null);
  useEffect(() => {
    const turn = ({ clientX, pointerType }: PointerEvent) => {
      if (pointerType === 'mouse') stage.current?.turn((clientX / innerWidth - 0.5) * 0.24);
    };
    addEventListener('pointermove', turn);
    return () => removeEventListener('pointermove', turn);
  }, []);
  return (
    <Scene
      scene={scene}
      palette={palettes.forest}
      className="th-scene"
      stage={stage}
      spill
      quiet=".ta-form, .th-hero h1"
      ground=".ta-artwork .t-ground, .th-hero .t-ground, .ta-ground"
    />
  );
};
