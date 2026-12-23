import { expect, test } from 'vite-plus/test';
import { doorstep, Lamps, roomAt } from './rooms';
import { VIEWS } from './views';

const { up, zoom, aspect, facing } = VIEWS.home;

test('a place just above the doorstep of a room is in this room, however the house is turned', () => {
  for (const turn of [facing, facing - 0.4, 0, 0.5])
    for (const room of [0, 1, 2, 3, 4]) {
      const stand = { turn, up, zoom, aspect };
      const [x, y] = doorstep(room, stand);
      expect(roomAt(x, y - 0.08, stand), `${room} at ${turn}`).toBe(room);
    }
});

test('there is no room beside the house, and none at its back', () => {
  expect(roomAt(0.02, 0.1, { turn: facing, up, zoom, aspect })).toBe(-1);
  expect(roomAt(0.5, 0.6, { turn: Math.PI, up, zoom, aspect })).toBe(-1);
});

test('one lamp stays on, the others dim, and later all are as in the picture', () => {
  const lamps = new Lamps();
  const settle = () => {
    for (let i = 0; i < 300 && lamps.step(1 / 60); i++);
  };
  expect(lamps.step(1 / 60)).toBe(false);
  lamps.light(2);
  settle();
  expect(lamps.now[2]).toBe(1);
  expect(lamps.now[0]).toBeLessThan(0.5);
  lamps.light(-1);
  settle();
  expect(lamps.isHome).toBe(true);
});
