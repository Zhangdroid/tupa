import { type PointerEvent, type RefObject, useEffect, useMemo, useRef } from 'react';
import { expose } from '../scene/expose';
import { HostStage } from '../scene/host-stage';
import { useStill } from './useStill';

/** A model that leans to the pointer. `still` is the picture of it that shows first. */
export const useModel = (
  canvas: RefObject<HTMLCanvasElement | null>,
  still: string,
  { name, first = 0, facing }: { name: string; first?: number; facing?: number },
) => {
  const stage = useRef<HostStage | null>(null);
  useStill(canvas, still);
  useEffect(() => {
    try {
      stage.current = new HostStage(canvas.current!, first, facing);
      expose(name, stage.current);
    } catch {
      return;
    }
    return () => stage.current?.dispose();
  }, [canvas, name, first, facing]);
  return useMemo(
    () => ({
      show: (shape: number) => stage.current?.show(shape),
      /** For something whose use will change the model. */
      near: {
        onPointerEnter: () => stage.current?.prepare(),
        onFocus: () => stage.current?.prepare(),
      },
      lean: {
        onPointerMove: ({ currentTarget, clientX }: PointerEvent<HTMLElement>) => {
          const box = currentTarget.getBoundingClientRect();
          stage.current?.lean(((clientX - box.left) / box.width) * 2 - 1);
        },
        onPointerLeave: () => stage.current?.lean(0),
      },
    }),
    [],
  );
};
