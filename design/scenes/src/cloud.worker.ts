import { createCloud, type SceneName } from './cloud';

const scope = self as unknown as Worker;
scope.onmessage = ({ data }: MessageEvent<{ name: SceneName; count: number }>) => {
  const cloud = createCloud(data.name, data.count);
  scope.postMessage(cloud, [cloud.position.buffer, cloud.look.buffer]);
};
