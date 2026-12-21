import { HOST_COUNT, hostShape } from './hosts';

for (let i = 0; i < HOST_COUNT; i++) {
  const shape = hostShape(i);
  self.postMessage(shape, { transfer: [shape.pos.buffer, shape.look.buffer] });
}
