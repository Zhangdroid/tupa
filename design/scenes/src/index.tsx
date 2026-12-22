import { useEffect, useRef, useState, type RefObject } from 'react';
import type { SceneName } from './names';
import type { PalettePair } from './palettes';
import { SceneStage } from './stage';

export { sceneNames, type SceneName } from './names';
export { palettes, type Palette, type PalettePair } from './palettes';
export type { Place } from './renderer';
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
 *
 * With `spill` the picture has no edge. Its grains drift over the whole window, behind the page, and
 * part around the pointer.
 */
export function Scene({
  scene,
  palette,
  className,
  stage,
  spill = false,
  quiet,
  ground,
}: {
  scene: SceneName;
  palette: PalettePair;
  className?: string;
  /** Receives the stage, to follow a finger or to load the next scene early. */
  stage?: RefObject<SceneStage | null>;
  spill?: boolean;
  /** A selector for the text that spilled grains keep away from. */
  quiet?: string;
  /** A selector for the ground that the picture stands on. No grain falls below it. */
  ground?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const own = useRef<SceneStage>(null);
  const ref = stage ?? own;
  const [first] = useState({ scene, palette, quiet, ground });

  useEffect(() => {
    // A lost WebGL context cannot be used again, so every mount gets a new canvas.
    const canvas = document.createElement('canvas');
    canvas.style.cssText =
      'display:block;width:100%;height:100%' +
      (spill ? ';position:fixed;inset:0;pointer-events:none' : '');
    box.current!.append(canvas);
    let current: SceneStage | undefined;
    try {
      current = new SceneStage(
        canvas,
        first.scene,
        first.palette,
        systemIsDark,
        spill ? box.current! : undefined,
        first.quiet,
        first.ground,
      );
      ref.current = current;
    } catch {
      canvas.remove();
    }
    const listening = new AbortController();
    if (spill && current) {
      const stage = current;
      const { signal } = listening;
      const options = { signal, passive: true };
      addEventListener('pointermove', (event) => stage.part(event.clientX, event.clientY), options);
      addEventListener(
        'pointerdown',
        (event) => stage.part(event.clientX, event.clientY, true),
        options,
      );
      const leave = () => stage.unpart();
      document.documentElement.addEventListener('pointerleave', leave, options);
      for (const type of ['pointerup', 'pointercancel'] as const)
        addEventListener(type, (event) => event.pointerType !== 'mouse' && leave(), options);
      addEventListener('scroll', stage.wake, { ...options, capture: true });
    }
    return () => {
      listening.abort();
      ref.current = null;
      current?.dispose();
      canvas.remove();
    };
  }, [first, ref, spill]);
  useEffect(() => ref.current?.show(scene), [scene, ref]);
  useEffect(() => ref.current?.recolor(palette), [palette, ref]);

  return <div ref={box} className={className} aria-hidden="true" />;
}
