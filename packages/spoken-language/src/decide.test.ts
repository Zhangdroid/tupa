import { expect, it } from 'vite-plus/test';
import { decide, Listener, rate, spoken, Voice, type Spoken } from './index';

const says = (language: Spoken, lead = 2) => spoken.map((one) => (one === language ? 0 : -lead));

it('prefers the languages of the person when it is close', () => {
  expect(decide([says('ko', 1)], ['zh', 'en']).language).toBe('zh');
  expect(decide([says('ko', 3)], ['zh', 'en']).language).toBe('ko');
  expect(decide([says('zh', 1), says('en', 4)], []).language).toBe('en');
  expect(decide([says('zh', 9)], []).sure).toBeGreaterThan(0.99);
});

const room = (seconds: number, loud: number) => {
  const sound = new Float32Array(seconds * rate);
  for (let at = 0; at < sound.length; at++) sound[at] = loud * Math.sin(at / 5);
  return sound;
};
const pieces = (sound: Float32Array) =>
  Array.from({ length: Math.floor(sound.length / 1024) }, (_, at) =>
    sound.subarray(at * 1024, at * 1024 + 1024),
  );

it('finds the first words in a room that is not silent', () => {
  const voice = new Voice();
  for (const piece of pieces(room(2, 0.006))) voice.hear(piece);
  expect(voice.start).toBeUndefined();
  for (const piece of pieces(room(1, 0.2))) voice.hear(piece);
  expect(voice.start! / rate).toBeCloseTo(1.9, 0);
});

it('hears a voice that is very quiet, and skips the rustle before it', () => {
  const quiet = new Voice();
  for (const piece of pieces(room(1, 0.0003))) quiet.hear(piece);
  for (const piece of pieces(room(1, 0.004))) quiet.hear(piece);
  expect(quiet.start! / rate).toBeCloseTo(0.9, 0);

  const rustle = new Voice();
  for (const piece of pieces(room(0.5, 0.01))) rustle.hear(piece);
  for (const piece of pieces(room(1, 0.0003))) rustle.hear(piece);
  expect(rustle.start).toBe(0);
  for (const piece of pieces(room(1, 0.2))) rustle.hear(piece);
  expect(rustle.start! / rate).toBeGreaterThan(1.2);
});

it('listens to the speech only, and longer when it is there', async () => {
  const heard: number[] = [];
  const listener = new Listener([], () => {}, {
    scores: async (sound) => {
      heard.push(sound.length / rate);
      return says('en');
    },
  });
  for (const piece of pieces(room(2, 0))) listener.hear(piece);
  expect(heard).toEqual([]);
  for (const piece of pieces(room(7.5, 0.2))) listener.hear(piece);
  expect(heard).toEqual([1, 1.5, 2, 3]);
  await listener.finish();
  expect(heard.slice(4)).toEqual([3, 3, 1.5]);
});
