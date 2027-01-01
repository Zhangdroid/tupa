import { archData } from './arch';

const data = archData();
(self as unknown as Worker).postMessage(data, {
  transfer: [data.home.buffer, data.look.buffer, data.from.buffer],
});
