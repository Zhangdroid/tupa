import { type ArchPlan, buildHeap } from './shape';

const scope = self as unknown as Worker;
scope.onmessage = ({ data }: MessageEvent<{ plan: ArchPlan; turn: number }>) => {
  const heap = buildHeap(data.plan);
  scope.postMessage({ ...heap, turn: data.turn }, [heap.grains.buffer]);
};
