import { Scene, type SceneName, sceneNames, type SceneStage } from '@tupa/scenes';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useMessages } from '../core/messages';

/** A grain scene without an edge. It turns a little towards the pointer, which parts its grains. */
export const Picture = ({
  scene,
  stage: given,
}: {
  scene: SceneName;
  stage?: RefObject<SceneStage | null>;
}) => {
  const own = useRef<SceneStage>(null);
  const stage = given ?? own;
  useEffect(() => {
    const turn = ({ clientX, pointerType }: PointerEvent) => {
      if (pointerType === 'mouse') stage.current?.turn((clientX / innerWidth - 0.5) * 0.24);
    };
    addEventListener('pointermove', turn);
    return () => removeEventListener('pointermove', turn);
  }, [stage]);
  return (
    <Scene
      scene={scene}
      className="th-scene"
      stage={stage}
      spill
      quiet=".ta-form, .th-hero h1"
      ground=".ta-artwork .t-ground, .th-hero .t-ground, .ta-ground"
    />
  );
};

const after = (scene: SceneName) =>
  sceneNames[(sceneNames.indexOf(scene) + 1) % sceneNames.length]!;

/** A small surprise: a touch turns the picture into the next one, until all have been there. */
export const LivingPicture = ({ first, className }: { first: SceneName; className: string }) => {
  const text = useMessages();
  const stage = useRef<SceneStage>(null);
  const [scene, setScene] = useState(first);
  // Only for someone who is about to touch it. Each scene takes a moment to scatter.
  const prepare = (next: SceneName) => stage.current?.prepare(next);
  return (
    <button
      type="button"
      className={className}
      aria-label={text.pictures[scene]}
      onPointerEnter={() => prepare(after(scene))}
      onFocus={() => prepare(after(scene))}
      onClick={() => {
        const next = after(scene);
        setScene(next);
        prepare(after(next));
      }}
    >
      <Picture scene={scene} stage={stage} />
    </button>
  );
};
