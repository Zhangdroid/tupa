import { archData } from './arch';

const data = archData();
self.postMessage(data, {
  transfer: [data.home.buffer, data.look.buffer, data.from.buffer],
});
