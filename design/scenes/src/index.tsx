import { useEffect, useRef, useState, type RefObject } from 'react';
import type { SceneName } from './names';
import type { PalettePair } from './palettes';
import { SceneStage } from './stage';

export { sceneNames, type SceneName } from './names';
export { palettes, type Palette, type PalettePair } from './palettes';
export { SceneStage } from './stage';

const systemIsDark = () => {
  const { style, dataset } = document.documentElement;
  const chosen = style.colorScheme || dataset.theme;
  return (
    chosen === 'dark' || (chosen !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  );
};

/**
 * A grain illustration that fills its box. Changing `scene` morphs to the new one. The picture is
 * decoration, so screen readers skip it. Without WebGL2 the box stays empty.
 */
export function Scene({
  scene,
  palette,
  className,
  stage,
}: {
  scene: SceneName;
  palette: PalettePair;
  className?: string;
  /** Receives the stage, to follow a finger or to load the next scene early. */
  stage?: RefObject<SceneStage | null>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const own = useRef<SceneStage>(null);
  const ref = stage ?? own;
  const [first] = useState({ scene, palette });

  useEffect(() => {
    // A lost WebGL context cannot be used again, so every mount gets a new canvas.
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    box.current!.append(canvas);
    let current: SceneStage | undefined;
    try {
      current = new SceneStage(canvas, first.scene, first.palette, systemIsDark);
      ref.current = current;
    } catch {
      canvas.remove();
    }
    return () => {
      ref.current = null;
      current?.dispose();
      canvas.remove();
    };
  }, [first, ref]);
  useEffect(() => ref.current?.show(scene), [scene, ref]);
  useEffect(() => ref.current?.recolor(palette), [palette, ref]);

  return <div ref={box} className={className} aria-hidden="true" />;
}
